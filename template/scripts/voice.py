#!/usr/bin/env python3
"""ElevenLabs helper for narration, checks and music.

The key comes from the ELEVENLABS_API_KEY environment variable (or a .env line in the project folder).
It is passed to curl on standard input, so it never appears in argv, files or logs.

  voice.py voices [--q 검색어] [--mine] [--json]         Korean voices in the public library (with preview links);
                                                        --mine lists the voices of this account (cloned ones too)
  voice.py sample "text" ID ID ID [--outdir audio/voices]   the same line read by each candidate voice, to compare
  voice.py tts "text" out.mp3 --voice ID [--stability .5 --similarity .8 --style .2 --speed 1.0 --seed N]
  voice.py lines audio/narration/lines.json --voice ID [same options]   one mp3 per line: n00.mp3, n01.mp3, ...
  voice.py stt audio.mp3                                Korean transcript (to check every line)
  voice.py music audio/music/spec.json audio/music/music.mp3   instrumental track from a section spec
"""
import argparse, json, os, subprocess, sys, time
from pathlib import Path

API = "https://api.elevenlabs.io"
MODEL = "eleven_multilingual_v2"
STT_MODEL = "scribe_v3"      # scribe_v1 is deprecated
MUSIC_MODEL = "music_v2_5"   # music_v1 is removed on 2027-01-31; v2 models take a list of chunks


def key():
    k = os.environ.get("ELEVENLABS_API_KEY")
    if not k and Path(".env").exists():
        for line in Path(".env").read_text().splitlines():
            if line.strip().startswith("ELEVENLABS_API_KEY="):
                k = line.split("=", 1)[1].strip().strip('"\'')
    if not k:
        sys.exit("ELEVENLABS_API_KEY is not set. export ELEVENLABS_API_KEY=... or put it in .env")
    return k


def request(method, path, body=None, form=None, audio=False, timeout=300):
    cmd = ["curl", "-sS", "-X", method, API + path, "-H", "@-", "--max-time", str(timeout), "-w", "\n%{http_code}"]
    if body is not None:
        cmd += ["-H", "Content-Type: application/json", "--data-binary", json.dumps(body, ensure_ascii=False)]
    for k, v in (form or {}).items():
        cmd += ["-F", f"{k}={v}"]
    hdr = f"xi-api-key: {key()}\n".encode()
    err = ""
    for attempt in range(6):
        r = subprocess.run(cmd, input=hdr, capture_output=True)
        err = r.stderr.decode("utf-8", "replace").strip()
        out, _, code = r.stdout.rpartition(b"\n")
        status = int(code or 0) if r.returncode == 0 else 0
        if status == 200:
            if audio and (out[:1] == b"{" or len(out) < 800):
                sys.exit(f"unexpected audio response: {out[:200]!r}")
            return out
        if status in (0, 429) or status >= 500:
            time.sleep(min(60, 4 * 2 ** attempt)); continue
        sys.exit(f"HTTP {status}: {out[:400].decode('utf-8', 'replace')}")
    sys.exit(f"gave up after 6 tries. {err}")


def tts(text, out, a):
    body = {"text": text, "model_id": MODEL, "language_code": "ko",
            "voice_settings": {"stability": a.stability, "similarity_boost": a.similarity, "style": a.style,
                               "use_speaker_boost": True, "speed": a.speed}}
    if a.seed is not None:
        body["seed"] = a.seed
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_bytes(request("POST", f"/v1/text-to-speech/{a.voice}?output_format=mp3_44100_128", body=body, audio=True))


def duration(p):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p]))


def stt(p):
    if not Path(p).is_file(): sys.exit(f"no such file: {p}")
    r = json.loads(request("POST", "/v1/speech-to-text", form={"model_id": STT_MODEL, "file": f"@{p}", "language_code": "kor"}))
    return r.get("text", "").strip()


def music(spec_path, out):
    """spec: {duration, bpm, key, minor, global_styles, negative_styles, sections:[{name,start,energy,style}], ending}
    Each section becomes one chunk (3-120 s) with the song-wide styles plus its own. No lyrics: the text is the section name only."""
    s = json.loads(Path(spec_path).read_text())
    words = [["sparse and quiet", "minimal"], ["building tension"], ["driving", "full arrangement"], ["peak energy", "maximum energy"]]
    feel = lambda e: list(words[0 if e < 0.25 else 1 if e < 0.5 else 2 if e < 0.75 else 3])
    base = s["global_styles"] + [f"{s['bpm']} BPM", f"{s['key']} {'minor' if s.get('minor') else 'major'}"]
    if not any("instrumental" in x for x in base): base.append("instrumental")
    neg = list(dict.fromkeys(s.get("negative_styles", []) + ["vocals", "singing", "lyrics"]))
    secs = s["sections"]; chunks = []
    for i, x in enumerate(secs):
        end = secs[i + 1]["start"] if i + 1 < len(secs) else s["duration"]
        ms = int((end - x["start"]) * 1000)
        if not 3000 <= ms <= 120000: sys.exit(f"section '{x['name']}' is {ms / 1000:.1f} s; each section must be 3-120 s")
        style = base + feel(x["energy"]) + [x["style"]] + ([s["ending"]] if i == len(secs) - 1 and s.get("ending") else [])
        chunks.append({"text": f"[{x['name']}]", "duration_ms": ms, "positive_styles": style, "negative_styles": neg})
    plan = {"chunks": chunks}
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).with_suffix(".plan.json").write_text(json.dumps(plan, ensure_ascii=False, indent=1))
    raw = request("POST", "/v1/music?output_format=mp3_44100_128", body={"composition_plan": plan, "model_id": MUSIC_MODEL}, audio=True, timeout=900)
    Path(out).write_bytes(raw)
    print(out, round(duration(out), 2), "s")


def main():
    p = argparse.ArgumentParser(); sub = p.add_subparsers(dest="cmd", required=True)
    def voice_opts(q):
        q.add_argument("--voice", required=True); q.add_argument("--stability", type=float, default=0.5)
        q.add_argument("--similarity", type=float, default=0.8); q.add_argument("--style", type=float, default=0.2)
        q.add_argument("--speed", type=float, default=1.0); q.add_argument("--seed", type=int)
    q = sub.add_parser("voices"); q.add_argument("--q", default=""); q.add_argument("--mine", action="store_true"); q.add_argument("--json", action="store_true")
    q = sub.add_parser("tts"); q.add_argument("text"); q.add_argument("out"); voice_opts(q)
    q = sub.add_parser("lines"); q.add_argument("lines"); voice_opts(q)
    q = sub.add_parser("sample"); q.add_argument("text"); q.add_argument("ids", nargs="+"); q.add_argument("--outdir", default="audio/voices")
    for k, v in (("stability", .5), ("similarity", .8), ("style", .2), ("speed", 1.0), ("seed", None)):
        q.add_argument("--" + k, type=float if k != "seed" else int, default=v)
    q = sub.add_parser("stt"); q.add_argument("file")
    q = sub.add_parser("music"); q.add_argument("spec"); q.add_argument("out")
    a = p.parse_args()
    if a.cmd == "voices":
        from urllib.parse import quote
        if a.mine:      # this account's own voices; the search is done here because the list is short
            r = json.loads(request("GET", "/v1/voices"))
            vs = [v for v in r.get("voices", []) if a.q.lower() in (v.get("name") or "").lower()]
        else:
            r = json.loads(request("GET", "/v1/shared-voices?page_size=50&language=ko" + (f"&search={quote(a.q)}" if a.q else "")))
            vs = r.get("voices", [])
        rows = [{"id": v["voice_id"], "name": v.get("name") or "", "gender": v.get("gender") or (v.get("labels") or {}).get("gender") or "",
                 "age": v.get("age") or (v.get("labels") or {}).get("age") or "", "category": v.get("category") or "",
                 "desc": (v.get("description") or (v.get("labels") or {}).get("description") or "")[:120], "preview": v.get("preview_url") or ""} for v in vs]
        if a.json: print(json.dumps(rows, ensure_ascii=False))
        else:
            for v in rows: print(v["id"], v["name"], v["gender"], v["age"], v["desc"][:60], v["preview"])
    elif a.cmd == "tts":
        tts(a.text, a.out, a); print(a.out, round(duration(a.out), 2), "s")
    elif a.cmd == "lines":
        L = json.loads(Path(a.lines).read_text()); d = Path(a.lines).parent
        for i, (t, text) in enumerate(L):
            out = str(d / f"n{i:02d}.mp3"); tts(text, out, a)
            dur = duration(out); nxt = L[i + 1][0] if i + 1 < len(L) else None
            gap = "" if nxt is None else f"  gap {nxt - t - dur:5.2f}" + ("  ! OVERLAP" if nxt - t - dur < 0.5 else "")
            print(f"n{i:02d} start {t:6.1f} dur {dur:5.2f}{gap}")
    elif a.cmd == "sample":
        out = Path(a.outdir); out.mkdir(parents=True, exist_ok=True)
        for vid in a.ids:
            a.voice = vid; f = str(out / f"{vid}.mp3"); tts(a.text, f, a); print(f, round(duration(f), 2), "s")
    elif a.cmd == "stt":
        print(stt(a.file))
    elif a.cmd == "music":
        music(a.spec, a.out)


if __name__ == "__main__":
    main()
