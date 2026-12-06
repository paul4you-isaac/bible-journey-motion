// usage: BJM_WORK=... PY=python3 node --test tests/build_player.test.mjs   (after tests/make_projects.sh)
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(process.env.BJM_WORK || '/tmp/bjm-work', 'ur');
const PY = process.env.PY || 'python3';
const out = path.join(dir, 'player');
const run = (cmd, args) => spawnSync(cmd, args, { cwd: dir, encoding: 'utf8' });
const build = (...args) => run('node', ['scripts/build_player.mjs', ...args]);
const exists = (f) => fs.existsSync(path.join(out, f));
const read = (f, enc = 'utf8') => fs.readFileSync(path.join(out, f), enc);
const walk = (d, base = d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name), base) : [path.relative(base, path.join(d, e.name))]);
const probe = (f, entries) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', entries, '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim();
const narr = (i) => path.join(dir, `audio/narration/n${String(i).padStart(2, '0')}.mp3`);
const clean = () => { for (let i = 0; i < 12; i++) fs.rmSync(narr(i), { force: true });
  for (const f of ['audio/mix.m4a', 'data/sources.json', 'media']) fs.rmSync(path.join(dir, f), { recursive: true, force: true }); };

test('build makes a self-contained player folder', () => {
  clean(); fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media/babylon.png'), fs.readFileSync(path.join(dir, 'data/dem.png')));
  fs.writeFileSync(path.join(dir, 'media/unused.png'), 'x');
  fs.writeFileSync(path.join(dir, 'data/sources.json'), JSON.stringify({ maps: [{ file: 'media/unused.png', title: 'scan' }],
    icons: { 바빌론: 'media/babylon.png', 라카: '../.env', 하란: 'media/missing.png' }, drafts: ['private'],
    passages: [{ id: 'p', ref: '창 11:31', text: '본문', at: { stop: '하란' }, memo: 'private' }] }));
  const r = build(); assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const f of ['index.html', 'app.js', 'style.css', 'player.js', 'player.css', 'player-core.js', 'journey.js', 'data/route.json', 'data/mosaic.json',
    'data/dem.png', 'data/sat.jpg', 'data/sat_light.jpg', 'data/player.json', 'data/sources.json', 'media/babylon.png', 'vendor/three/build/three.module.js',
    'vendor/three/examples/jsm/lines/Line2.js', 'vendor/three/examples/jsm/lines/LineSegmentsGeometry.js']) assert.ok(exists(f), f);
  const all = walk(out);
  assert.ok(!all.some((f) => /(^|\/)\.env|\.py$|\.mjs$|\/n\d\d\.mp3$|node_modules|unused|missing/.test(f)), all.join(' '));
  for (const f of all.filter((f) => /\.(js|html)$/.test(f) && !f.startsWith('vendor/'))) assert.ok(!/['"]\.\.\//.test(read(f)), `${f} still points outside the folder`);
  assert.ok(!all.some((f) => read(f, 'latin1').includes('ELEVENLABS')));
  const pj = JSON.parse(read('data/player.json'));
  assert.equal(pj.lines.length, 12); assert.ok(pj.lines.every((l) => l.dur >= 2 && typeof l.t === 'number' && l.text)); assert.equal(pj.audio, null);
  const src = JSON.parse(read('data/sources.json'));
  assert.equal(src.maps, undefined, 'map scans stay out of the public folder'); assert.deepEqual(src.icons, { 바빌론: 'media/babylon.png' });
  assert.equal(src.passages.length, 1);
  assert.deepEqual(Object.keys(src).sort(), ['icons', 'notes', 'passages']); assert.equal(src.passages[0].memo, undefined);
  assert.ok(Math.max(...probe(path.join(out, 'data/sat_light.jpg'), 'stream=width,height').split(',').map(Number)) <= 2048);
});

test('built player runs from its own folder, in both qualities', async () => {
  const { openPage } = await import(path.join(dir, 'scripts/page.mjs'));
  for (const query of ['', 'quality=light']) {
    const errors = [];
    const { page, close } = await openPage('split', { root: out, dirs: null, path: '/index.html', query, viewport: { width: 1280, height: 800 } });
    try {
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.waitForFunction(() => window.player, null, { timeout: 30000 });
      await page.evaluate(() => window.player.seek(1500));
      assert.equal(await page.evaluate(() => window.player.frame), 1500);
      assert.equal(await page.evaluate(() => document.querySelector('#stops li:nth-child(2) img').getAttribute('src')), './media/babylon.png');
      assert.equal(await page.evaluate(() => document.querySelector('#stops li:nth-child(2) img').naturalWidth > 0), true);
      assert.deepEqual(errors, []);
    } finally { await close(); }
  }
});

test('build refuses a folder that is not an earlier player build', () => {
  const other = path.join(dir, 'notes'); fs.mkdirSync(other, { recursive: true }); fs.writeFileSync(path.join(other, 'keep.txt'), 'mine');
  try {
    const r = build('--out', 'notes'); assert.equal(r.status, 1);
    assert.equal(fs.readFileSync(path.join(other, 'keep.txt'), 'utf8'), 'mine');
    assert.equal(build('--out', '.').status, 1); assert.equal(build('--out', 'data').status, 1);
  } finally { fs.rmSync(other, { recursive: true, force: true }); }
});

test('a build that fails leaves the earlier build in place', () => {
  const pj = path.join(dir, 'render/player.js'), keep = fs.readFileSync(pj, 'utf8');
  assert.equal(build().status, 0);
  try {
    fs.writeFileSync(pj, keep.replace("const UP = '../';", "const UP = '../' ;"));
    assert.equal(build().status, 1);
    assert.ok(exists('index.html') && exists('data/player.json') && exists('player.js'), 'earlier build is still there');
    assert.ok(!fs.existsSync(out + '.tmp'));
  } finally { fs.writeFileSync(pj, keep); }
  assert.equal(build().status, 0);
});

test('mix without music, then the build carries the audio', () => {
  for (let i = 0; i < 12; i++) execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=44100', '-t', '3', narr(i)]);
  try {
    assert.ok(!fs.existsSync(path.join(dir, 'audio/music/music.mp3')));
    const m = run(PY, ['scripts/mix_audio.py']); assert.equal(m.status, 0, m.stderr); assert.match(m.stdout, /음악 없음/);
    assert.ok(Math.abs(Number(probe(path.join(dir, 'audio/mix.m4a'), 'format=duration')) - 180) < 0.2);
    const head = fs.readFileSync(path.join(dir, 'audio/mix.m4a')).subarray(0, 4096).toString('latin1');
    assert.ok(head.includes('moov'), 'index is at the front of the file, so phones can start without the whole download');
    const r = build(); assert.equal(r.status, 0, r.stderr + r.stdout);
    const pj = JSON.parse(read('data/player.json'));
    assert.equal(pj.audio, 'audio/mix.m4a'); assert.ok(exists('audio/mix.m4a'));
    assert.ok(pj.lines.every((l) => Math.abs(l.dur - 3) < 0.2), 'line length comes from the narration file');
    assert.ok(!walk(out).some((f) => /\.mp3$/.test(f)));
  } finally { clean(); }
});

const PLUGIN = path.resolve(import.meta.dirname, '..');
const update = (d) => spawnSync('sh', [path.join(PLUGIN, 'bin/update_journey.sh'), d], { encoding: 'utf8' });

test('project version: build asks for an update, update_journey.sh brings the template in and keeps journey.js', () => {
  const ver = path.join(dir, 'VERSION');
  assert.equal(fs.readFileSync(ver, 'utf8').trim(), '2');
  const before = fs.readFileSync(path.join(dir, 'render/journey.js'), 'utf8') + '// my edit\n';
  fs.writeFileSync(path.join(dir, 'render/journey.js'), before);
  try {
    fs.rmSync(ver); fs.rmSync(path.join(dir, 'render/player.html'));
    const b = build(); assert.equal(b.status, 1); assert.match(b.stderr, /update_journey\.sh/);
    const u = update(dir); assert.equal(u.status, 0, u.stderr + u.stdout);
    assert.ok(fs.existsSync(path.join(dir, 'render/player.html')));
    assert.equal(fs.readFileSync(path.join(dir, 'render/journey.js'), 'utf8'), before);
    assert.equal(fs.readFileSync(ver, 'utf8').trim(), '2');
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('render.bak') && fs.existsSync(path.join(dir, f, 'journey.js'))));
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('scripts.bak') && fs.existsSync(path.join(dir, f, 'page.mjs'))));
    assert.ok(fs.existsSync(path.join(dir, 'data/route.json')) && fs.existsSync(path.join(dir, 'node_modules/three')));
    const baks = () => fs.readdirSync(dir).filter((f) => f.startsWith('render.bak'));
    assert.equal(baks().length, 1);
    fs.appendFileSync(path.join(dir, 'render/style.css'), '/* my style */');
    execFileSync('sleep', ['1.1']);
    assert.equal(update(dir).status, 0); assert.equal(update(dir).status, 0);
    assert.ok(baks().length >= 2, 'every run keeps its own backup');
    assert.ok(baks().some((b) => fs.readFileSync(path.join(dir, b, 'style.css'), 'utf8').includes('my style')), 'an edit made between two updates is still in a backup');
    assert.equal(build().status, 0);
  } finally { for (const d of fs.readdirSync(dir).filter((f) => /^(render|scripts)\.bak/.test(f))) fs.rmSync(path.join(dir, d), { recursive: true, force: true }); }
});

test('update_journey.sh leaves a folder alone when it has no journey.js', () => {
  const d = path.join(dir, '..', 'not-a-project');
  fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(path.join(d, 'render'), { recursive: true }); fs.mkdirSync(path.join(d, 'scripts'));
  fs.writeFileSync(path.join(d, 'render/app.js'), 'old');
  try {
    assert.equal(update(d).status, 1);
    assert.equal(fs.readFileSync(path.join(d, 'render/app.js'), 'utf8'), 'old'); assert.ok(!fs.readdirSync(d).some((f) => f.includes('.bak')));
    assert.equal(update(path.join(d, 'nothing')).status, 1);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
