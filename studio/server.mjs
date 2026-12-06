// usage: node studio/server.mjs <project-dir> [--port N] [--no-open]
// Local studio for one journey project: sources, narration script, voice, export, with the player as a live preview.
//   /studio/  the studio page (studio/public)
//   /p/       the project's files, read only: render/, data/, node_modules/, audio/, media/
//   /api/     edits a fixed set of project files and runs the project's own scripts as jobs
// Listens on 127.0.0.1 only. Requests with another Host name or from another site are refused.
// The ElevenLabs key is never read here: scripts/voice.py reads it. The page only learns whether a key exists.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2), pi = argv.indexOf('--port');
const PORT = pi >= 0 ? Number(argv[pi + 1]) : 4190;
const projArg = argv.find((a, i) => !a.startsWith('--') && (pi < 0 || i !== pi + 1));
const die = (m) => { console.error(m); process.exit(1); };
if (!projArg) die('usage: node studio/server.mjs <project-dir> [--port N] [--no-open]');
const PROJ = path.resolve(projArg);
const P = (...a) => path.join(PROJ, ...a);
const has = (...a) => fs.existsSync(P(...a));
if (!has('render/journey.js')) die(`not a journey project (no render/journey.js): ${PROJ}`);
if ((has('VERSION') ? Number(fs.readFileSync(P('VERSION'), 'utf8')) || 1 : 1) < 2 || !has('render/player.html'))
  die(`this project is older than the player. Update it first:  sh ${path.join(HERE, '..', 'bin/update_journey.sh')} "${PROJ}"`);
if (!has('data/route.json')) die('data/route.json is missing. 먼저 fetch_tiles.py와 build_route.py를 실행하세요.');
const PY = process.env.PY || 'python3';
const NAME = path.basename(PROJ);

const readJSON = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; } };
const writeJSON = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(f + '.tmp', f); };
const nfile = (i) => P('audio/narration', `n${String(i).padStart(2, '0')}.mp3`);
class Bad extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }
const str = (v, max, what) => { if (typeof v !== 'string' || v.length > max) throw new Bad(`${what}: 글자여야 하고 ${max}자까지입니다`); return v; };

// ---------- project facts ----------
const route = () => readJSON(P('data/route.json'), { stops: [], km: [0] });
const stops = () => route().stops.map((s) => ({ name: s.name, km: s.km }));
const totalKm = () => { const r = route(); return r.stops.length ? r.stops[r.stops.length - 1].km : 0; };
const durCache = new Map();
function duration(f) {
  if (!fs.existsSync(f)) return null;
  const st = fs.statSync(f), k = `${f}:${st.size}:${st.mtimeMs}`;
  if (!durCache.has(k)) {
    let d = null;
    try { d = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' })) || null; } catch { /* unreadable file */ }
    durCache.set(k, d);
  }
  return durCache.get(k);
}
// A script file that is there but cannot be read is an error, never an empty script: saving over it would lose it.
function readLines() {
  const f = P('audio/narration/lines.json'); if (!fs.existsSync(f)) return { L: [], err: null };
  let L; try { L = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return { L: [], err: 'audio/narration/lines.json을 읽지 못했습니다 (JSON 형식 오류). 파일을 고친 뒤 이 화면을 새로 여세요. 그때까지 대본은 저장되지 않습니다.' }; }
  if (!Array.isArray(L) || !L.every((x) => Array.isArray(x) && typeof x[0] === 'number' && Number.isFinite(x[0]) && typeof x[1] === 'string'))
    return { L: [], err: 'audio/narration/lines.json에 형식이 맞지 않는 줄이 있습니다. 줄마다 [시작 초, "문장"]이어야 합니다. 파일을 고친 뒤 이 화면을 새로 여세요.' };
  return { L, err: null };
}
const rawLines = () => readLines().L;
let saveErr = null;           // a script save that started and could not finish yet
const linesError = () => saveErr || readLines().err;
const made = () => { const m = readJSON(P('audio/narration/made.json'), null); return Array.isArray(m) ? m : null; };
function lines() {
  const L = rawLines(), m = made();
  return L.map(([t, text], i) => {
    const f = nfile(i), dur = duration(f), next = L[i + 1]?.[0];
    const gap = dur != null && next != null ? +(next - t - dur).toFixed(2) : null;
    // made.json remembers the text each take was made from; a project without it (made by hand) is taken as up to date
    const state = dur == null ? 'none' : (m && m[i] != null && m[i] !== text ? 'stale' : 'ok');
    return { t, text, dur: dur == null ? null : +dur.toFixed(2), gap, warn: gap != null && gap < 0.5, state, v: dur == null ? 0 : Math.round(fs.statSync(f).mtimeMs) };
  });
}
const hasKey = () => !!process.env.ELEVENLABS_API_KEY || (has('.env') && /^\s*ELEVENLABS_API_KEY=\S/m.test(fs.readFileSync(P('.env'), 'utf8')));
const VOICE0 = { voice: '', name: '', stability: 0.5, similarity: 0.8, style: 0.2, speed: 1.0 };
const voice = () => ({ ...VOICE0, ...readJSON(P('audio/narration/voice.json'), {}) });
function sources() {
  const r = readJSON(P('data/sources.json'), {}), o = r && typeof r === 'object' && !Array.isArray(r) ? r : {};
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  return { maps: arr(o.maps), passages: arr(o.passages), notes: arr(o.notes), icons: o.icons && typeof o.icons === 'object' && !Array.isArray(o.icons) ? o.icons : {} };
}
function state() {
  const sz = (f) => (has(f) ? fs.statSync(P(f)).size : 0);
  settleSave();
  return { name: NAME, stops: stops(), totalKm: totalKm(), lines: lines(), linesError: linesError(), sources: sources(), voice: voice(), hasKey: hasKey(),
    files: { music: sz('audio/music/music.mp3'), mix: sz('audio/mix.m4a'), mixTime: has('audio/mix.m4a') ? fs.statSync(P('audio/mix.m4a')).mtimeMs : 0,
      player: has('player/index.html'), playerPath: P('player'), spec: has('audio/music/spec.json') ? fs.readFileSync(P('audio/music/spec.json'), 'utf8') : '',
      videos: has('output') ? fs.readdirSync(P('output')).filter((f) => f.endsWith('.mp4')) : [], timeline: has('data/kmAt.json') },
    job: jobView() };
}
function playerJson() {
  return { lines: lines().map((l) => ({ t: l.t, dur: l.dur ?? Math.max(2, l.text.length / 6), text: l.text })), audio: has('audio/mix.m4a') ? 'audio/mix.m4a' : null };
}

// ---------- validation ----------
const mediaFile = (v, what) => {
  str(v, 200, what);
  const p = path.resolve(PROJ, v);
  if (!p.startsWith(P('media') + path.sep) || path.relative(PROJ, p).split(path.sep).some((x) => x.startsWith('.')) || !fs.existsSync(p)) throw new Bad(`${what}: media/ 안에 있는 파일이어야 합니다`);
  return path.relative(PROJ, p).split(path.sep).join('/');
};
function placeOf(at, what) {
  if (at && typeof at === 'object' && typeof at.stop === 'string') {
    if (!stops().some((s) => s.name === at.stop)) throw new Bad(`${what}: "${at.stop}"은(는) 이 여정의 지명이 아닙니다`);
    return { stop: at.stop };
  }
  if (at && typeof at === 'object' && typeof at.km === 'number' && Number.isFinite(at.km) && at.km >= 0 && at.km <= totalKm()) return { km: at.km };
  throw new Bad(`${what}: 붙일 지명을 고르거나 0–${totalKm()} 사이의 km를 적어 주세요`);
}
function cleanSources(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Bad('sources: 형식이 맞지 않습니다');
  const arr = (v, what) => { if (v == null) return []; if (!Array.isArray(v) || v.length > 200) throw new Bad(`${what}: 목록이어야 하고 200개까지입니다`); return v; };
  const id = (v, i, p) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : `${p}${i + 1}`);
  let end = false;
  const passages = arr(b.passages, '성경 본문').map((x, i) => {
    const what = `성경 본문 ${i + 1}`; if (!x || typeof x !== 'object') throw new Bad(`${what}: 형식이 맞지 않습니다`);
    const text = str(x.text, 5000, `${what} 본문`); if (!text.trim()) throw new Bad(`${what}: 본문이 비어 있습니다`);
    const endCard = !!x.endCard && !end; end = end || endCard;
    return { id: id(x.id, i, 'p'), ref: str(x.ref ?? '', 100, `${what} 장절`), text, at: placeOf(x.at, what), ...(endCard ? { endCard: true } : {}) };
  });
  const notes = arr(b.notes, '관련 텍스트').map((x, i) => {
    const what = `관련 텍스트 ${i + 1}`; if (!x || typeof x !== 'object') throw new Bad(`${what}: 형식이 맞지 않습니다`);
    const text = str(x.text, 5000, `${what} 내용`); if (!text.trim()) throw new Bad(`${what}: 내용이 비어 있습니다`);
    return { id: id(x.id, i, 'n'), title: str(x.title ?? '', 100, `${what} 제목`), text, at: placeOf(x.at, what) };
  });
  const maps = arr(b.maps, '지도 이미지').map((x, i) => ({ file: mediaFile(x?.file, `지도 이미지 ${i + 1}`), title: str(x?.title ?? '', 100, '지도 제목') }));
  const icons = {};
  if (b.icons != null) {
    if (typeof b.icons !== 'object' || Array.isArray(b.icons)) throw new Bad('아이콘: 형식이 맞지 않습니다');
    for (const [name, f] of Object.entries(b.icons)) {
      if (!stops().some((s) => s.name === name)) throw new Bad(`아이콘: "${name}"은(는) 이 여정의 지명이 아닙니다`);
      icons[name] = mediaFile(f, `아이콘 ${name}`);
    }
  }
  return { maps, passages, notes, icons };
}
function saveUpload(kind, name, buf) {
  if (!['map', 'icon'].includes(kind)) throw new Bad('kind는 map 또는 icon입니다');
  if (!buf.length) throw new Bad('빈 파일입니다');
  const hex = buf.subarray(0, 12).toString('hex'), head = buf.subarray(0, 2000).toString('utf8');
  let ext = null;
  if (hex.startsWith('89504e470d0a1a0a')) ext = '.png';
  else if (hex.startsWith('ffd8ff')) ext = '.jpg';
  else if (hex.startsWith('52494646') && buf.subarray(8, 12).toString('latin1') === 'WEBP') ext = '.webp';
  else if (/<svg[\s>]/i.test(head)) {
    const all = buf.toString('utf8');
    if (/<script|<foreignObject|\son\w+\s*=|javascript:|<!ENTITY|<iframe|<embed|<object/i.test(all)) throw new Bad('이 SVG에는 스크립트나 외부 내용이 들어 있어 받을 수 없습니다. PNG로 바꿔 올려 주세요.');
    ext = '.svg';
  }
  if (!ext) throw new Bad('그림 파일(PNG, JPG, WEBP, SVG)만 올릴 수 있습니다');
  const base = (path.basename(String(name || 'image').replace(/\\/g, '/')).replace(/\.[^.]*$/, '').normalize('NFC').replace(/[^\w가-힣-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)) || 'image';
  fs.mkdirSync(P('media'), { recursive: true });
  let file = `${base}${ext}`; for (let n = 2; fs.existsSync(P('media', file)); n++) file = `${base}-${n}${ext}`;
  fs.writeFileSync(P('media', file), buf);
  return `media/${file}`;
}
// Saving the script: every take follows its line to the new position; takes of removed lines go to removed/, never deleted.
function saveLines(b) {
  if (!Array.isArray(b) || b.length > 200) throw new Bad('대본: 목록이어야 하고 200줄까지입니다');
  settleSave(); if (linesError()) throw new Bad(linesError(), 409);
  const old = rawLines(), oldMade = made() || old.map((x) => x[1]);
  const rows = b.map((x, i) => {
    const what = `${i + 1}번째 줄`; if (!x || typeof x !== 'object') throw new Bad(`${what}: 형식이 맞지 않습니다`);
    if (typeof x.t !== 'number' || !Number.isFinite(x.t) || x.t < 0 || x.t > 3600) throw new Bad(`${what}: 시작 시각은 0 이상의 초여야 합니다`);
    const text = str(x.text, 600, `${what} 문장`).trim(); if (!text) throw new Bad(`${what}: 문장이 비어 있습니다`);
    const from = Number.isInteger(x.from) && x.from >= 0 && x.from < old.length ? x.from : null;
    return { t: Math.round(x.t * 100) / 100, text, from };
  }).sort((a, c) => a.t - c.t);
  const used = new Set();
  for (const r of rows) { if (r.from != null && used.has(r.from)) r.from = null; if (r.from != null) used.add(r.from); }
  // 1. stage: the new files are prepared beside the old ones (takes as links under their new names). Nothing old is touched yet.
  const dir = P('audio/narration'), stage = STAGE(); fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage, { recursive: true });
  const keep = [];
  const newMade = rows.map((r, j) => {
    if (r.from == null || !fs.existsSync(nfile(r.from))) return null;
    const to = path.join(stage, path.basename(nfile(j)));
    try { fs.linkSync(nfile(r.from), to); } catch { fs.copyFileSync(nfile(r.from), to); }
    keep.push(r.from); return oldMade[r.from] ?? old[r.from][1];
  });
  fs.writeFileSync(path.join(stage, 'lines.json'), JSON.stringify(rows.map((r) => [r.t, r.text]), null, 1));
  fs.writeFileSync(path.join(stage, 'made.json'), JSON.stringify(newMade, null, 1));
  // 2. commit: from the moment the plan file exists the save is always carried to its end, now or at the next start
  writeJSON(PLAN(), { phase: 'clear', stamp: Date.now(), keep });
  finishSave();
}
const PLAN = () => P('audio/narration/.save-plan.json'), STAGE = () => P('audio/narration/.save-stage');
function finishSave() {
  const dir = P('audio/narration'), stage = STAGE(), plan = readJSON(PLAN(), null);
  if (!plan) { fs.rmSync(stage, { recursive: true, force: true }); return; }          // staged but never committed: the old files are whole
  if (plan.phase === 'clear') {                                                       // old takes leave: kept ones live on in the stage, the rest go to removed/
    for (const f of fs.readdirSync(dir)) {
      const m = /^n(\d+)\.mp3$/.exec(f); if (!m) continue;
      if (plan.keep.includes(+m[1])) fs.rmSync(path.join(dir, f));
      else { fs.mkdirSync(path.join(dir, 'removed'), { recursive: true }); fs.renameSync(path.join(dir, f), path.join(dir, 'removed', `${plan.stamp}-${f}`)); }
    }
    writeJSON(PLAN(), { ...plan, phase: 'place' });
  }
  for (const f of fs.readdirSync(stage)) if (/^n\d+\.mp3$/.test(f)) fs.renameSync(path.join(stage, f), path.join(dir, f));
  for (const f of ['made.json', 'lines.json']) if (fs.existsSync(path.join(stage, f))) fs.renameSync(path.join(stage, f), path.join(dir, f));
  fs.rmSync(PLAN()); fs.rmSync(stage, { recursive: true, force: true });
}
function settleSave() {
  if (!fs.existsSync(PLAN()) && !fs.existsSync(STAGE())) { saveErr = null; return; }
  try { finishSave(); saveErr = null; } catch (e) { saveErr = `대본 저장을 끝내지 못했습니다 (${e.code || e.message}). 디스크 여유 공간과 audio/narration 폴더를 확인한 뒤 이 화면을 새로 여세요.`; }
}
function saveVoice(b) {
  if (!b || typeof b !== 'object') throw new Bad('성우 설정: 형식이 맞지 않습니다');
  const id = str(b.voice ?? '', 60, '보이스 ID').trim();
  if (id && !/^[A-Za-z0-9]{10,40}$/.test(id)) throw new Bad('보이스 ID는 영문과 숫자 10–40자입니다');
  const num = (v, lo, hi, what) => { if (typeof v !== 'number' || !(v >= lo && v <= hi)) throw new Bad(`${what}: ${lo}–${hi} 사이의 수여야 합니다`); return v; };
  writeJSON(P('audio/narration/voice.json'), { voice: id, name: str(b.name ?? '', 80, '성우 이름'), stability: num(b.stability, 0, 1, 'stability'),
    similarity: num(b.similarity, 0, 1, 'similarity'), style: num(b.style, 0, 1, 'style'), speed: num(b.speed, 0.7, 1.2, 'speed') });
}
const voiceArgs = () => { const v = voice(); if (!v.voice) throw new Bad('성우 탭에서 성우를 먼저 정해 주세요'); 
  return ['--voice', v.voice, '--stability', String(v.stability), '--similarity', String(v.similarity), '--style', String(v.style), '--speed', String(v.speed)]; };
const needKey = () => { if (!hasKey()) throw new Bad('ElevenLabs 키가 없습니다. 터미널에서 export ELEVENLABS_API_KEY=... 를 하거나 프로젝트 폴더의 .env에 적은 뒤 제작 화면을 다시 여세요.'); };
const norm = (s) => String(s).normalize('NFC').replace(/[\s.,!?·…"'“”‘’\-–—:;()[\]]/g, '');

// ---------- jobs: one at a time ----------
let job = null, jobSeq = 0;
const jobView = () => (job ? { id: job.id, kind: job.kind, label: job.label, state: job.state, progress: job.progress, log: job.log.slice(-12), result: job.result ?? null } : null);
function runOne(cmd, args, onLine) {
  return new Promise((resolve, reject) => {
    const c = spawn(cmd, args, { cwd: PROJ, env: process.env }); let out = '', buf = '';
    const feed = (d) => { const s = d.toString(); out += s; buf += s; const parts = buf.split(/\r?\n/); buf = parts.pop(); parts.forEach((l) => l.trim() && onLine(l)); };
    c.stdout.on('data', feed); c.stderr.on('data', feed);
    c.on('error', (e) => reject(new Error(`${cmd}: ${e.message}`)));
    c.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${path.basename(cmd)} ${args[0] ?? ''} 실패 (exit ${code})`))));
  });
}
function startJob(kind, label, steps, after) {
  if (job && job.state === 'running') throw new Bad('다른 작업이 진행 중입니다. 끝난 뒤에 다시 눌러 주세요.', 409);
  const j = job = { id: ++jobSeq, kind, label, state: 'running', progress: null, log: [], result: null };
  (async () => {
    try {
      for (let i = 0; i < steps.length; i++) {
        const [cmd, args] = steps[i];
        j.out = await runOne(cmd, args, (l) => { j.log.push(l.slice(0, 300)); if (j.log.length > 200) j.log.shift();
          const m = /^frame (\d+)\/(\d+)/.exec(l); if (m) j.progress = +(((i + m[1] / m[2]) / steps.length)).toFixed(3); });
      }
      j.result = after ? (await after(j.out)) ?? null : null; j.state = 'done';
    } catch (e) { j.log.push(String(e.message)); j.state = 'failed'; }
  })();
  return { job: j.id };
}

// ---------- http ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg' };
const PDIRS = ['render', 'data', 'node_modules', 'audio', 'media'];
function sendFile(req, res, root, rel, dirs) {
  const p = path.resolve(root, '.' + rel), parts = path.relative(root, p).split(path.sep), type = TYPES[path.extname(p).toLowerCase()];
  const ok = p.startsWith(root + path.sep) && (!dirs || dirs.includes(parts[0])) && !parts.some((s) => s.startsWith('.')) && type;
  if (!ok || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404); return res.end(); }
  const size = fs.statSync(p).size, head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (type === 'image/svg+xml') head['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'";
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let a = 0, b = size - 1, code = 200;
  if (m && (m[1] || m[2])) {
    a = m[1] ? +m[1] : Math.max(0, size - +m[2]); b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
    if (a > b || a >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    code = 206; head['Content-Range'] = `bytes ${a}-${b}/${size}`;
  }
  res.writeHead(code, { ...head, 'Content-Length': b - a + 1 });
  if (req.method === 'HEAD' || size === 0) return res.end();
  const st = fs.createReadStream(p, { start: a, end: b }); st.on('error', () => res.destroy()); res.on('close', () => st.destroy()); st.pipe(res);
}
function body(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { reject(new Bad(`파일이 너무 큽니다 (${Math.round(max / 1e6)} MB까지)`, 413)); req.resume(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject);
  });
}
const jsonBody = async (req) => { try { return JSON.parse((await body(req, 2e6)).toString('utf8') || 'null'); } catch (e) { if (e instanceof Bad) throw e; throw new Bad('JSON 형식이 맞지 않습니다'); } };
const paid = (b) => { if (!b || b.confirm !== true) throw new Bad('유료 호출입니다. 확인이 필요합니다.'); };

async function api(req, res, url) {
  const r = url.pathname.slice(5), M = req.method, q = url.searchParams;
  let m;
  if (M === 'GET' && r === 'state') return state();
  if (M === 'GET' && r === 'job') return { job: jobView() };
  if (M === 'PUT' && r === 'sources') { writeJSON(P('data/sources.json'), cleanSources(await jsonBody(req))); return state(); }
  if (M === 'POST' && r === 'upload') return { file: saveUpload(q.get('kind'), q.get('name'), await body(req, 10e6)) };
  if (M === 'PUT' && r === 'lines') {
    const b = await jsonBody(req);   // a running job writes takes by line number: the numbers must not change under it
    if (job && job.state === 'running') throw new Bad('작업이 진행 중입니다. 끝난 뒤에 대본을 저장해 주세요.', 409);
    saveLines(b); return state();
  }
  if (M === 'POST' && (m = /^line\/(\d+)\/(tts|stt)$/.exec(r))) {
    const i = +m[1], L = rawLines(); if (i >= L.length) throw new Bad('그런 줄이 없습니다', 404);
    needKey();
    if (m[2] === 'tts') return startJob('tts', `${i + 1}번째 줄 음성 만들기`, [[PY, ['scripts/voice.py', 'tts', L[i][1], nfile(i), ...voiceArgs()]]], () => {
      const mm = made() || L.map((x, k) => (fs.existsSync(nfile(k)) ? x[1] : null)); mm[i] = L[i][1]; writeJSON(P('audio/narration/made.json'), mm); });
    if (!fs.existsSync(nfile(i))) throw new Bad('이 줄에는 아직 음성이 없습니다');
    return startJob('stt', `${i + 1}번째 줄 받아쓰기`, [[PY, ['scripts/voice.py', 'stt', nfile(i)]]], (out) => {
      const heard = out.trim().split(/\r?\n/).pop() || ''; return { line: i, heard, match: norm(heard) === norm(L[i][1]) }; });
  }
  if (M === 'GET' && r === 'kmtime') {
    const km = Number(q.get('km')), K = readJSON(P('data/kmAt.json'), null);
    if (!Array.isArray(K)) throw new Bad('data/kmAt.json이 없습니다. 프로젝트 폴더에서 node scripts/timeline.mjs 를 먼저 실행하세요.');
    if (!(km >= 0 && km <= totalKm())) throw new Bad(`km는 0–${totalKm()} 사이여야 합니다`);
    const f = K.findIndex((v) => v >= km - 0.05); return { km, t: f < 0 ? null : +(f / 30).toFixed(1) };
  }
  if (M === 'GET' && r === 'voices') {
    needKey(); const args = ['scripts/voice.py', 'voices', '--json']; if (q.get('mine') === '1') args.push('--mine');
    const s = (q.get('q') || '').slice(0, 60); if (s) args.push('--q', s);
    const out = await runOne(PY, args, () => {}); try { return { voices: JSON.parse(out.trim().split(/\r?\n/).pop()) }; } catch { throw new Bad('성우 목록을 읽지 못했습니다', 502); }
  }
  if (M === 'PUT' && r === 'voice') { saveVoice(await jsonBody(req)); return state(); }
  if (M === 'POST' && r === 'voice/sample') {
    const b = await jsonBody(req); needKey();
    const ids = Array.isArray(b?.ids) ? b.ids.filter((x) => typeof x === 'string' && /^[A-Za-z0-9]{10,40}$/.test(x)).slice(0, 5) : [];
    if (!ids.length) throw new Bad('후보를 한 명 이상 골라 주세요');
    const text = (typeof b.text === 'string' && b.text.trim() ? b.text.trim() : rawLines()[0]?.[1] || '').slice(0, 300); if (!text) throw new Bad('샘플로 읽을 문장이 없습니다');
    const v = voice();      // settings on screen (not yet saved) are used when they are valid
    for (const [k, lo, hi] of [['stability', 0, 1], ['similarity', 0, 1], ['style', 0, 1], ['speed', 0.7, 1.2]]) { const x = b.settings?.[k]; if (typeof x === 'number' && x >= lo && x <= hi) v[k] = x; }
    return startJob('sample', `후보 ${ids.length}명 샘플 만들기`, [[PY, ['scripts/voice.py', 'sample', text, ...ids, '--stability', String(v.stability), '--similarity', String(v.similarity), '--style', String(v.style), '--speed', String(v.speed)]]],
      () => ({ samples: ids.filter((id) => has('audio/voices', id + '.mp3')).map((id) => ({ id, file: `audio/voices/${id}.mp3` })) }));
  }
  if (M === 'POST' && r === 'voice/all') {
    paid(await jsonBody(req)); needKey(); const L = rawLines(); if (!L.length) throw new Bad('대본이 비어 있습니다');
    return startJob('all', `전체 ${L.length}줄 음성 만들기`, [[PY, ['scripts/voice.py', 'lines', 'audio/narration/lines.json', ...voiceArgs()]]], () => { writeJSON(P('audio/narration/made.json'), L.map((x) => x[1])); });
  }
  if (M === 'PUT' && r === 'music/spec') {
    const b = await jsonBody(req), text = str(b?.text, 20000, '음악 설정'); let s;
    try { s = JSON.parse(text); } catch { throw new Bad('음악 설정이 JSON 형식이 아닙니다'); }
    if (!s || !Array.isArray(s.sections) || !Array.isArray(s.global_styles) || typeof s.duration !== 'number') throw new Bad('음악 설정에는 duration, global_styles, sections가 있어야 합니다');
    fs.mkdirSync(P('audio/music'), { recursive: true }); fs.writeFileSync(P('audio/music/spec.json'), text); return state();
  }
  if (M === 'POST' && r === 'music/upload') {
    const buf = await body(req, 40e6), h = buf.subarray(0, 3);
    if (!(h.toString('latin1') === 'ID3' || (h[0] === 0xff && (h[1] & 0xe0) === 0xe0))) throw new Bad('mp3 파일만 올릴 수 있습니다');
    fs.mkdirSync(P('audio/music'), { recursive: true });
    if (has('audio/music/music.mp3')) fs.renameSync(P('audio/music/music.mp3'), P('audio/music', `music-${Date.now()}.bak.mp3`));
    fs.writeFileSync(P('audio/music/music.mp3'), buf); return state();
  }
  if (M === 'POST' && r === 'music/generate') {
    paid(await jsonBody(req)); needKey(); if (!has('audio/music/spec.json')) throw new Bad('음악 설정(spec.json)이 없습니다');
    // made beside the old file and swapped in only when it exists: a refused or failed job leaves music.mp3 as it was
    return startJob('music', '음악 만들기', [[PY, ['scripts/voice.py', 'music', 'audio/music/spec.json', 'audio/music/music.new.mp3']]], () => {
      if (has('audio/music/music.mp3')) fs.renameSync(P('audio/music/music.mp3'), P('audio/music', `music-${Date.now()}.bak.mp3`));
      fs.renameSync(P('audio/music/music.new.mp3'), P('audio/music/music.mp3'));
    });
  }
  if (M === 'POST' && r === 'mix') {
    const L = lines(); if (!L.length || L.some((l) => l.dur == null)) throw new Bad('음성이 없는 줄이 있습니다. 대본 탭에서 먼저 만들어 주세요.');
    if (!has('data/timeline.json')) throw new Bad('data/timeline.json이 없습니다. 프로젝트 폴더에서 node scripts/timeline.mjs 를 먼저 실행하세요.');
    return startJob('mix', '믹스 만들기', [[PY, ['scripts/mix_audio.py']]]);
  }
  if (M === 'POST' && r === 'build') return startJob('build', '플레이어 만들기', [['node', ['scripts/build_player.mjs']]], () => ({ path: P('player') }));
  if (M === 'POST' && r === 'video') {
    const b = await jsonBody(req); if (!b || b.confirm !== true) throw new Bad('영상 만들기는 오래 걸립니다. 확인이 필요합니다.');
    fs.mkdirSync(P('output'), { recursive: true });
    const steps = [['node', ['scripts/capture.mjs', 'split', `output/${NAME}_분할.mp4`]], ['node', ['scripts/capture.mjs', 'integrated', `output/${NAME}_통합.mp4`]]];
    if (has('audio/mix.m4a')) for (const k of ['분할', '통합']) steps.push(['ffmpeg', ['-y', '-v', 'error', '-i', `output/${NAME}_${k}.mp4`, '-i', 'audio/mix.m4a', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'copy', '-shortest', `output/${NAME}_${k}_음성.mp4`]]);
    return startJob('video', '영상 만들기 (분할, 통합)', steps, () => ({ path: P('output') }));
  }
  throw new Bad('없는 주소입니다', 404);
}

const server = http.createServer(async (req, res) => {
  const port = server.address().port, hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const deny = (code, msg) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: msg })); };
  if (!hosts.includes(req.headers.host)) return deny(403, 'wrong host');                  // another name pointed at this address
  const origin = req.headers.origin, site = req.headers['sec-fetch-site'];
  const own = hosts.map((h) => 'http://' + h);
  let url; try { url = new URL(req.url, own[0]); decodeURIComponent(url.pathname); } catch { return deny(400, 'bad url'); }
  const rel = decodeURIComponent(url.pathname);
  if (rel.startsWith('/api/')) {
    // a browser always names the sending site on a write, and on any request from another site; both must be this studio
    const write = !['GET', 'HEAD'].includes(req.method);
    if ((origin !== undefined && !own.includes(origin)) || (write && origin === undefined) || (site !== undefined && site !== 'same-origin' && !(site === 'none' && !write)))
      return deny(403, '다른 곳에서 온 요청은 받지 않습니다');
    try {
      const out = await api(req, res, url);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(out));
    } catch (e) { if (!(e instanceof Bad)) console.error(e); deny(e instanceof Bad ? e.code : 500, e instanceof Bad ? e.message : '서버 오류: ' + e.message); }
    return;
  }
  if (!['GET', 'HEAD'].includes(req.method)) return deny(405, 'method');
  if (rel === '/') { res.writeHead(302, { Location: '/studio/' }); return res.end(); }
  if (rel === '/p/data/player.json') { res.writeHead(200, { 'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store' }); return res.end(JSON.stringify(playerJson())); }
  if (rel.startsWith('/p/')) return sendFile(req, res, PROJ, rel.slice(2), PDIRS);
  if (rel.startsWith('/studio/')) {
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' https:; frame-src 'self'; frame-ancestors 'none'");
    return sendFile(req, res, path.join(HERE, 'public'), rel.slice(7) === '/' ? '/index.html' : rel.slice(7), null);
  }
  deny(404, 'not found');
});
server.on('error', (e) => die(e.code === 'EADDRINUSE' ? `port ${PORT} is in use: try  --port ${PORT + 1}` : String(e)));
settleSave();
server.listen(PORT, '127.0.0.1', () => {
  const u = `http://127.0.0.1:${server.address().port}/studio/`;
  console.log(`studio: ${u}   project: ${PROJ}   (Ctrl+C to stop)`);
  if (!hasKey()) console.log('ElevenLabs 키가 없습니다. 소스와 대본 편집은 되고, 음성·음악 만들기는 키를 넣은 뒤에 됩니다.');
  if (!argv.includes('--no-open') && process.platform === 'darwin') spawn('open', [u], { stdio: 'ignore', detached: true }).unref();
});
