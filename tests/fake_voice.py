#!/usr/bin/env python3
# Stand-in for scripts/voice.py in tests: same commands, no network, no key.
# tts writes a tone whose length follows the text length; stt answers with the text the file was made from.
import json, os, subprocess, sys, time
from pathlib import Path
a = sys.argv[1:]
time.sleep(float(os.environ.get("FAKE_VOICE_DELAY", "0")))
def tone(text, out):
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=220:sample_rate=44100", "-t", str(round(1 + len(text) / 20, 2)), out], check=True)
    Path(out + ".txt").write_text(text)
if a[0] == "tts": tone(a[1], a[2]); print(a[2])
elif a[0] == "stt": print(Path(a[1] + ".txt").read_text() if Path(a[1] + ".txt").exists() else "다른 말")
elif a[0] == "lines":
    L = json.loads(Path(a[1]).read_text())
    for i, (t, text) in enumerate(L): tone(text, str(Path(a[1]).parent / f"n{i:02d}.mp3")); print(f"n{i:02d}")
elif a[0] == "sample":
    print(" ".join(a[2:]))
    ids = [x for x in a[2:] if not x.startswith("--")][: len(a)]
    ids = [x for x in ids if x.isalnum() and len(x) >= 10]
    for v in ids: tone(a[1], f"audio/voices/{v}.mp3")
elif a[0] == "voices":
    print(json.dumps([{"id": "AAAAAAAAAAAAAAAAAAAA", "name": "가짜 성우" + (" (내 보이스)" if "--mine" in a else ""), "gender": "female", "desc": "시험용", "preview": ""}], ensure_ascii=False))
elif a[0] == "music": tone("x" * 40, a[2]); print(a[2])
