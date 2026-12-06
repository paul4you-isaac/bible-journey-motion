// usage: node scripts/build_player.mjs [--out player]
// Makes a folder that plays the journey in a browser: the page, the map data, the mixed audio and the icons.
// The folder is plain files, so any static host (or scripts/serve_player.mjs) can serve it.
// It never copies .env, scripts/, the narration takes or the map scans listed under "maps" in data/sources.json.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let TMP = null;                        // the build is put together here and moved into place only when it is complete
const stop = (msg) => { if (TMP) fs.rmSync(TMP, { recursive: true, force: true }); console.error(msg); process.exit(1); };
const argv = process.argv.slice(2), oi = argv.indexOf('--out');
const OUT = path.resolve(ROOT, oi >= 0 && argv[oi + 1] ? argv[oi + 1] : 'player');
const src = (...p) => path.join(ROOT, ...p), old = (...p) => path.join(OUT, ...p), dst = (...p) => path.join(TMP, ...p);
const has = (...p) => fs.existsSync(src(...p));

// ---- checks before anything is written
const version = has('VERSION') ? Number(fs.readFileSync(src('VERSION'), 'utf8')) || 1 : 1;   // projects from before the player have no VERSION
if (version < 2) stop('this project is older than the player. Update it first:  sh <plugin>/bin/update_journey.sh ' + ROOT);
if (OUT === ROOT || ROOT.startsWith(OUT + path.sep)) stop(`cannot build into the project folder itself: ${OUT}`);
if (fs.existsSync(OUT) && fs.readdirSync(OUT).length) {
  const mine = fs.existsSync(old('index.html')) && fs.existsSync(old('data', 'player.json'));
  if (!mine) stop(`refusing to replace ${OUT}: it is not empty and is not an earlier player build`);
}
for (const f of ['data/route.json', 'data/mosaic.json', 'data/dem.png', 'data/sat.jpg'])
  if (!has(f)) stop(`${f} is missing. 먼저 fetch_tiles.py와 build_route.py를 실행하세요.`);
for (const f of ['render/player.html', 'render/player.js', 'render/player.css', 'render/player-core.js'])
  if (!has(f)) stop(`${f} is missing: this project is older than the player. Run the plugin's bin/update_journey.sh on it.`);

TMP = OUT + '.tmp';
fs.rmSync(TMP, { recursive: true, force: true });
process.on('uncaughtException', (e) => stop(`build failed: ${e.message}`));
for (const d of ['data', 'vendor/three/build', 'vendor/three/examples/jsm/lines']) fs.mkdirSync(dst(d), { recursive: true });

// ---- page and code, with paths that stay inside the folder
const UPLINE = "const UP = '../';";
const edit = (from, to, steps) => {
  let s = fs.readFileSync(src('render', from), 'utf8');
  for (const [a, b] of steps) { if (!s.includes(a)) stop(`${from}: expected to find ${a}`); s = s.split(a).join(b); }
  if (/['"]\.\.\//.test(s)) stop(`${from}: a path still points outside the player folder`);
  fs.writeFileSync(dst(to), s);
};
edit('player.html', 'index.html', [['"../node_modules/three/build/three.module.js"', '"./vendor/three/build/three.module.js"']]);
edit('app.js', 'app.js', [[UPLINE, "const UP = './';"], ["'../node_modules/three/", "'./vendor/three/"]]);
edit('player.js', 'player.js', [[UPLINE, "const UP = './';"]]);
for (const f of ['style.css', 'player.css', 'player-core.js', 'journey.js']) fs.copyFileSync(src('render', f), dst(f));

const three = src('node_modules', 'three');
if (!fs.existsSync(three)) stop('node_modules/three is missing: run npm install');
fs.copyFileSync(path.join(three, 'build', fs.existsSync(path.join(three, 'build/three.module.min.js')) ? 'three.module.min.js' : 'three.module.js'), dst('vendor/three/build/three.module.js'));
for (const f of ['Line2', 'LineGeometry', 'LineMaterial', 'LineSegments2', 'LineSegmentsGeometry'])
  fs.copyFileSync(path.join(three, 'examples/jsm/lines', f + '.js'), dst('vendor/three/examples/jsm/lines', f + '.js'));
if (fs.existsSync(path.join(three, 'LICENSE'))) fs.copyFileSync(path.join(three, 'LICENSE'), dst('vendor/three/LICENSE'));

// ---- map data; a smaller satellite picture for phones
for (const f of ['route.json', 'mosaic.json', 'dem.png', 'sat.jpg']) fs.copyFileSync(src('data', f), dst('data', f));
const [sw, sh] = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', src('data/sat.jpg')], { encoding: 'utf8' }).trim().split(',').map(Number);
if (Math.max(sw, sh) <= 2048) fs.copyFileSync(src('data/sat.jpg'), dst('data/sat_light.jpg'));
else execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', src('data/sat.jpg'), '-vf', sw >= sh ? 'scale=2048:-2' : 'scale=-2:2048', '-q:v', '3', dst('data/sat_light.jpg')]);

// ---- narration lines (subtitles) and audio
const lines = [];
if (has('audio/narration/lines.json')) {
  JSON.parse(fs.readFileSync(src('audio/narration/lines.json'), 'utf8')).forEach(([t, text], i) => {
    const mp3 = src('audio/narration', `n${String(i).padStart(2, '0')}.mp3`);
    let dur = Math.max(2, String(text).length / 6);
    if (fs.existsSync(mp3)) dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3], { encoding: 'utf8' })) || dur;
    lines.push({ t: Number(t), dur: +dur.toFixed(2), text: String(text) });
  });
}
let audio = null;
if (has('audio/mix.m4a')) { fs.mkdirSync(dst('audio')); fs.copyFileSync(src('audio/mix.m4a'), dst('audio/mix.m4a')); audio = 'audio/mix.m4a'; }
fs.writeFileSync(dst('data/player.json'), JSON.stringify({ lines, audio }));

// ---- sources: passages, notes and icons go along; map scans stay behind
const warn = [];
if (has('data/sources.json')) {
  let S = null;
  try { S = JSON.parse(fs.readFileSync(src('data/sources.json'), 'utf8')); } catch { warn.push('data/sources.json is not valid JSON: left out'); }
  if (S && typeof S === 'object') {
    const icons = {};
    for (const [name, file] of Object.entries(S.icons && typeof S.icons === 'object' ? S.icons : {})) {
      const p = typeof file === 'string' ? path.resolve(ROOT, file) : '';
      const ok = p.startsWith(src('media') + path.sep) && !path.relative(ROOT, p).split(path.sep).some((x) => x.startsWith('.'))
        && /\.(png|jpe?g|webp|svg)$/i.test(p) && fs.existsSync(p) && fs.statSync(p).isFile();
      if (!ok) { warn.push(`icon for ${name} left out (not a picture inside media/): ${file}`); continue; }
      const rel = path.relative(ROOT, p).split(path.sep).join('/');
      fs.mkdirSync(path.dirname(dst(rel)), { recursive: true }); fs.copyFileSync(p, dst(rel)); icons[name] = rel;
    }
    // only what the player shows is published: named fields of passages and notes, and the icons
    const pick = (list, keys) => (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object')
      .map((x) => Object.fromEntries(keys.filter((k) => k in x).map((k) => [k, x[k]])));
    fs.writeFileSync(dst('data/sources.json'), JSON.stringify({ passages: pick(S.passages, ['id', 'ref', 'text', 'at', 'endCard']),
      notes: pick(S.notes, ['id', 'title', 'text', 'at']), icons }));
  }
}

const files = fs.readdirSync(TMP, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
const bytes = files.reduce((n, e) => n + fs.statSync(path.join(e.parentPath ?? e.path, e.name)).size, 0);
fs.rmSync(OUT, { recursive: true, force: true });
fs.renameSync(TMP, OUT); TMP = null;
warn.forEach((w) => console.log('!', w));
console.log(`player ready: ${OUT}  (${files.length} files, ${(bytes / 1e6).toFixed(1)} MB, ${lines.length} subtitle lines, audio ${audio ? 'yes' : 'no'})`);
const shown = OUT.startsWith(ROOT + path.sep) ? path.relative(ROOT, OUT) : OUT;
console.log(`look at it:  node scripts/serve_player.mjs ${/\s/.test(shown) ? JSON.stringify(shown) : shown}`);
console.log('공개 웹에 올리면 위성 사진 파일도 함께 올라갑니다. Esri World Imagery 이용 조건을 먼저 확인하세요.');
