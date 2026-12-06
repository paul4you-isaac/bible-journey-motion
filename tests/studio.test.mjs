// usage: BJM_WORK=... node --test tests/studio.test.mjs   (after tests/make_projects.sh)
// Starts the studio server on the ur test project with a stand-in for voice.py (no network, no key use).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PLUGIN = path.resolve(import.meta.dirname, '..');
const dir = path.join(process.env.BJM_WORK || '/tmp/bjm-work', 'ur');
const P = (...a) => path.join(dir, ...a);
const PORT = 4391, BASE = `http://127.0.0.1:${PORT}`;
let proc, log = '';
const realVoice = fs.readFileSync(path.join(PLUGIN, 'template/scripts/voice.py'));
const origLines = fs.readFileSync(path.join(PLUGIN, 'examples/ur-haran/lines.json'));
const H = { Origin: BASE };
const call = async (method, url, bodyv, headers = H) => {
  const r = await fetch(BASE + url, { method, headers: { ...headers }, body: bodyv === undefined ? undefined : (Buffer.isBuffer(bodyv) ? bodyv : JSON.stringify(bodyv)) });
  let j = null; try { j = await r.json(); } catch { /* not json */ }
  return { status: r.status, j };
};
const waitJob = async () => { for (let i = 0; i < 200; i++) { const { j } = await call('GET', '/api/job'); if (j.job && j.job.state !== 'running') return j.job; await new Promise((r) => setTimeout(r, 100)); } throw new Error('job did not finish'); };
const png = () => fs.readFileSync(P('data/dem.png')).subarray(0, 50000);
function reset() {
  for (const f of ['data/sources.json', 'media', 'audio/narration/made.json', 'audio/narration/voice.json', 'audio/narration/removed', 'audio/voices', 'audio/mix.m4a', 'audio/music/music.mp3', '.env'])
    fs.rmSync(P(f), { recursive: true, force: true });
  for (const f of fs.readdirSync(P('audio/narration'))) if (/\.mp3(\.txt)?$|^\./.test(f)) fs.rmSync(P('audio/narration', f), { recursive: true });
  for (const f of fs.readdirSync(P('audio/music'))) if (/\.bak\.mp3$|\.mp3\.txt$/.test(f)) fs.rmSync(P('audio/music', f));
  fs.writeFileSync(P('audio/narration/lines.json'), origLines);
}

before(async () => {
  reset();
  fs.writeFileSync(P('scripts/voice.py'), fs.readFileSync(path.join(PLUGIN, 'tests/fake_voice.py')));
  fs.writeFileSync(P('.env'), 'ELEVENLABS_API_KEY=test-key-not-real\n');
  proc = spawn('node', [path.join(PLUGIN, 'studio/server.mjs'), dir, '--port', String(PORT), '--no-open'], { env: { ...process.env, PY: process.env.PY || 'python3', ELEVENLABS_API_KEY: '' } });
  proc.stdout.on('data', (d) => { log += d; }); proc.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 50 && !log.includes('studio:'); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(log.includes('studio:'), log);
});
after(() => { proc?.kill(); reset(); fs.writeFileSync(P('scripts/voice.py'), realVoice); });

test('state shows the project and never the key', async () => {
  const { status, j } = await call('GET', '/api/state');
  assert.equal(status, 200); assert.equal(j.stops.length, 5); assert.equal(j.lines.length, 12); assert.equal(j.hasKey, true);
  assert.equal(j.lines[0].state, 'none'); assert.ok(!JSON.stringify(j).includes('test-key-not-real'));
  assert.equal((await fetch(BASE + '/p/.env')).status, 404); assert.equal((await fetch(BASE + '/p/scripts/voice.py')).status, 404);
  assert.equal((await fetch(BASE + '/p/render/player.html')).status, 200); assert.equal((await fetch(BASE + '/studio/')).status, 200);
  const pj = await (await fetch(BASE + '/p/data/player.json')).json(); assert.equal(pj.lines.length, 12); assert.equal(pj.audio, null);
});

test('requests from another site or under another host name are refused', async () => {
  assert.equal((await call('PUT', '/api/sources', { passages: [] }, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await call('PUT', '/api/sources', { passages: [] }, {})).status, 403, 'a write must say where it comes from');
  assert.equal((await call('GET', '/api/state', undefined, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await call('GET', '/api/state', undefined, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  const raw = execFileSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '-H', 'Host: evil.example', BASE + '/api/state'], { encoding: 'utf8' });
  assert.equal(raw, '403');
  assert.ok(!fs.existsSync(P('data/sources.json')));
});

test('sources: saved when valid, refused with a reason when not', async () => {
  const up = await call('POST', '/api/upload?kind=icon&name=' + encodeURIComponent('../../바빌론 탑.png'), png());
  assert.equal(up.status, 200, JSON.stringify(up.j)); assert.match(up.j.file, /^media\/[^/]+\.png$/); assert.ok(fs.existsSync(P(up.j.file)));
  assert.ok(!fs.existsSync(path.join(dir, '..', '바빌론 탑.png')));
  const good = { passages: [{ ref: '창 11:31', text: '데라가…', at: { stop: '하란' }, endCard: true }, { ref: '창 12:1', text: '여호와께서…', at: { km: 500 }, endCard: true }],
    notes: [{ title: '강', text: '유프라테스', at: { km: 480 } }], icons: { 바빌론: up.j.file }, maps: [{ file: up.j.file, title: '지도' }], extra: 'dropped' };
  const r = await call('PUT', '/api/sources', good); assert.equal(r.status, 200, JSON.stringify(r.j));
  const saved = JSON.parse(fs.readFileSync(P('data/sources.json'), 'utf8'));
  assert.deepEqual(Object.keys(saved).sort(), ['icons', 'maps', 'notes', 'passages']); assert.equal(saved.passages[0].endCard, true); assert.equal(saved.passages[1].endCard, undefined);
  for (const bad of [{ passages: [{ ref: 'x', text: 't', at: { stop: '없는곳' } }] }, { notes: [{ title: 'x', text: 't', at: { km: 99999 } }] }, { notes: [{ title: 'x', text: '', at: { km: 1 } }] },
    { icons: { 바빌론: '../.env' } }, { icons: { 바빌론: 'data/dem.png' } }, { icons: { 없는곳: up.j.file } }, { passages: 'x' }, []]) {
    const b = await call('PUT', '/api/sources', bad); assert.equal(b.status, 400, JSON.stringify(bad)); assert.ok(b.j.error.length > 3);
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(P('data/sources.json'), 'utf8')), saved, 'a refused save changes nothing');
});

test('uploads: pictures only, 10 MB at most, no scripts in SVG', async () => {
  assert.equal((await call('POST', '/api/upload?kind=map&name=a.png', Buffer.from('#!/bin/sh\nrm -rf /'))).status, 400);
  assert.equal((await call('POST', '/api/upload?kind=map&name=a.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).status, 400);
  assert.equal((await call('POST', '/api/upload?kind=map&name=a.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"></svg>'))).status, 400);
  const ok = await call('POST', '/api/upload?kind=map&name=a.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>')); assert.equal(ok.status, 200);
  assert.match((await fetch(BASE + '/p/' + ok.j.file)).headers.get('content-security-policy') || '', /default-src 'none'/);
  assert.equal((await call('POST', '/api/upload?kind=other&name=a.png', png())).status, 400);
  const big = Buffer.concat([png(), Buffer.alloc(10.5e6)]);
  const r = await call('POST', '/api/upload?kind=map&name=big.png', big).catch(() => ({ status: 413 })); assert.equal(r.status, 413);
  const again = await call('POST', '/api/upload?kind=map&name=a.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')); assert.notEqual(again.j.file, ok.j.file, 'an existing file is not overwritten');
});

test('script: a take follows its line, an edited line is marked, a removed take is kept', async () => {
  await call('PUT', '/api/voice', { voice: 'AAAAAAAAAAAAAAAAAAAA', name: '가짜', stability: 0.5, similarity: 0.8, style: 0.2, speed: 1 });
  assert.equal((await call('POST', '/api/voice/all', {})).status, 400, 'needs confirm');
  assert.equal((await call('POST', '/api/voice/all', { confirm: true })).status, 200);
  assert.equal((await call('POST', '/api/build')).status, 409, 'one job at a time');
  assert.equal((await waitJob()).state, 'done');
  let s = (await call('GET', '/api/state')).j; assert.ok(s.lines.every((l) => l.state === 'ok' && l.dur > 1));
  const text2 = s.lines[2].text, dur2 = s.lines[2].dur;
  // delete line 1, edit line 3's text, add a new line at the end
  const next = s.lines.map((l, i) => ({ t: l.t, text: l.text, from: i })).filter((_, i) => i !== 1);
  next[2].text = '고친 문장입니다.'; next.push({ t: 175, text: '새 줄입니다.', from: null });
  const r = await call('PUT', '/api/lines', next); assert.equal(r.status, 200, JSON.stringify(r.j)); s = r.j;
  assert.equal(s.lines.length, 12); assert.equal(s.lines[1].text, text2); assert.equal(s.lines[1].dur, dur2, 'the take moved up with its line'); assert.equal(s.lines[1].state, 'ok');
  assert.equal(s.lines[2].state, 'stale'); assert.equal(s.lines[11].state, 'none');
  assert.equal(fs.readFileSync(P('audio/narration/n01.mp3.txt'), 'utf8') !== text2, true);   // sidecar of the fake is not moved; the mp3 is what matters
  assert.equal(fs.readdirSync(P('audio/narration/removed')).filter((f) => f.endsWith('n01.mp3')).length, 1);
  // remake the edited line: new length, state ok
  const before = s.lines[2].dur;
  assert.equal((await call('POST', '/api/line/2/tts')).status, 200); assert.equal((await waitJob()).state, 'done');
  s = (await call('GET', '/api/state')).j; assert.equal(s.lines[2].state, 'ok'); assert.notEqual(s.lines[2].dur, before);
  // transcription check: same text matches, a different take does not
  assert.equal((await call('POST', '/api/line/2/stt')).status, 200); let j = await waitJob(); assert.equal(j.result.match, true);
  assert.equal((await call('POST', '/api/line/1/stt')).status, 200); j = await waitJob(); assert.equal(j.result.match, false, 'the fake answers with other words for a moved take');
  assert.equal((await call('POST', '/api/line/11/stt')).status, 400); assert.equal((await call('POST', '/api/line/99/tts')).status, 404);
  for (const bad of [[{ t: -1, text: 'x' }], [{ t: 1, text: '' }], [{ t: 'a', text: 'x' }], 'x']) assert.equal((await call('PUT', '/api/lines', bad)).status, 400);
  const kt = await call('GET', '/api/kmtime?km=238'); assert.equal(kt.status, 200); assert.ok(Math.abs(kt.j.t - 43.4) < 0.3, String(kt.j.t));
});

test('review: a save that fails midway is finished later and takes stay with their lines', async () => {
  let s = (await call('GET', '/api/state')).j; const was = s.lines.map((l) => ({ text: l.text, dur: l.dur }));
  fs.rmSync(P('audio/narration/made.json'), { force: true }); fs.mkdirSync(P('audio/narration/made.json/x'), { recursive: true });   // the last write of the save cannot succeed
  const next = s.lines.map((l, i) => ({ t: l.t, text: l.text, from: i })); [next[0].t, next[1].t] = [next[1].t, next[0].t]; next[4].text = '실패한 저장에서 고친 문장.';
  assert.equal((await call('PUT', '/api/lines', next)).status, 500);
  s = (await call('GET', '/api/state')).j; assert.ok(s.linesError, 'the page is told the save is unfinished');
  assert.equal((await call('PUT', '/api/lines', next)).status, 409, 'no new save on top of an unfinished one');
  fs.rmSync(P('audio/narration/made.json'), { recursive: true });
  s = (await call('GET', '/api/state')).j; assert.equal(s.linesError, null);
  assert.equal(s.lines[0].text, was[1].text); assert.equal(s.lines[0].dur, was[1].dur); assert.equal(s.lines[1].text, was[0].text); assert.equal(s.lines[1].dur, was[0].dur);
  assert.equal(s.lines[4].state, 'stale'); assert.equal(s.lines[5].state, 'ok'); assert.equal(s.lines[5].dur, was[5].dur);
  assert.deepEqual(fs.readdirSync(P('audio/narration')).filter((f) => f.startsWith('.')), []);
});

test('review: an unreadable lines.json is reported, never overwritten', async () => {
  const f = P('audio/narration/lines.json'), keep = fs.readFileSync(f);
  for (const bad of ['[[1,"가"],]', '[["1","가"],[2,"나"]]']) {
    fs.writeFileSync(f, bad);
    const s = (await call('GET', '/api/state')).j; assert.ok(s.linesError, bad); assert.equal(s.lines.length, 0);
    assert.equal((await call('PUT', '/api/lines', [{ t: 1, text: '새 줄', from: null }])).status, 409);
    assert.equal(fs.readFileSync(f, 'utf8'), bad);
  }
  fs.writeFileSync(f, keep); assert.equal((await call('GET', '/api/state')).j.linesError, null);
});

test('review: while a job runs the script cannot be saved and music.mp3 is not touched', async () => {
  const s = (await call('GET', '/api/state')).j, rows = s.lines.map((l, i) => ({ t: l.t, text: l.text, from: i }));
  fs.mkdirSync(P('audio/music'), { recursive: true }); fs.writeFileSync(P('audio/music/music.mp3'), Buffer.from('ID3 old music'));
  if (!fs.existsSync(P('audio/music/spec.json'))) fs.copyFileSync(path.join(PLUGIN, 'examples/ur-haran/music_spec.json'), P('audio/music/spec.json'));
  assert.equal((await call('POST', '/api/line/0/tts')).status, 200);
  assert.equal((await call('PUT', '/api/lines', rows.slice(1))).status, 409);
  assert.equal((await call('POST', '/api/music/generate', { confirm: true })).status, 409);
  assert.equal(fs.readFileSync(P('audio/music/music.mp3'), 'utf8'), 'ID3 old music');
  assert.equal((await waitJob()).state, 'done'); assert.equal((await call('GET', '/api/state')).j.lines.length, 12);
  assert.equal((await call('POST', '/api/music/generate', { confirm: true })).status, 200); assert.equal((await waitJob()).state, 'done');
  assert.ok(fs.statSync(P('audio/music/music.mp3')).size > 1000); assert.equal(fs.readdirSync(P('audio/music')).filter((x) => x.endsWith('.bak.mp3')).length, 1);
  fs.rmSync(P('audio/music/music.mp3'));
});

test('review: a sources.json of the wrong shape still opens', async () => {
  fs.writeFileSync(P('data/sources.json'), '{"passages":null,"notes":"x","icons":[1],"maps":[null]}');
  const s = (await call('GET', '/api/state')).j; assert.deepEqual(s.sources, { maps: [], passages: [], notes: [], icons: {} });
});

test('voice: list, samples, settings', async () => {
  const v = await call('GET', '/api/voices?mine=1'); assert.equal(v.status, 200); assert.match(v.j.voices[0].name, /내 보이스/);
  assert.equal((await call('POST', '/api/voice/sample', { ids: ['bad id!'] })).status, 400);
  assert.equal((await call('POST', '/api/voice/sample', { ids: ['AAAAAAAAAAAAAAAAAAAA', '../../x'], settings: { speed: 0.9, style: 7 } })).status, 200);
  const j = await waitJob(); assert.equal(j.state, 'done'); assert.deepEqual(j.result.samples.map((x) => x.id), ['AAAAAAAAAAAAAAAAAAAA']);
  assert.ok(j.log.join(' ').includes('--speed 0.9') && j.log.join(' ').includes('--style 0.2'), 'samples use the settings on screen when they are valid');
  assert.equal((await fetch(BASE + '/p/' + j.result.samples[0].file)).status, 200);
  assert.equal((await call('PUT', '/api/voice', { voice: 'x;rm', stability: 0.5, similarity: 0.8, style: 0.2, speed: 1 })).status, 400);
  assert.equal((await call('PUT', '/api/voice', { voice: 'AAAAAAAAAAAAAAAAAAAA', stability: 9, similarity: 0.8, style: 0.2, speed: 1 })).status, 400);
});

test('export: music needs confirm, mix and player build run as jobs', async () => {
  assert.equal((await call('POST', '/api/music/generate', {})).status, 400);
  assert.equal((await call('POST', '/api/music/upload', Buffer.from('not an mp3'))).status, 400);
  assert.equal((await call('PUT', '/api/music/spec', { text: '{bad' })).status, 400);
  // every line needs a take before the mix
  assert.equal((await call('POST', '/api/mix')).status, 400);
  assert.equal((await call('POST', '/api/line/11/tts')).status, 200); await waitJob();
  assert.equal((await call('POST', '/api/mix')).status, 200); let j = await waitJob(); assert.equal(j.state, 'done', j.log.join('\n'));
  assert.ok(fs.existsSync(P('audio/mix.m4a')));
  assert.equal((await (await fetch(BASE + '/p/data/player.json')).json()).audio, 'audio/mix.m4a');
  assert.equal((await call('POST', '/api/build')).status, 200); j = await waitJob(); assert.equal(j.state, 'done', j.log.join('\n'));
  assert.ok(fs.existsSync(P('player/index.html')));
  assert.equal((await call('POST', '/api/video', {})).status, 400);
});

test('without a key the page still opens and says why voice actions are blocked', async () => {
  fs.rmSync(P('.env'));
  const s = (await call('GET', '/api/state')).j; assert.equal(s.hasKey, false);
  const r = await call('POST', '/api/line/0/tts'); assert.equal(r.status, 400); assert.match(r.j.error, /키/);
  assert.equal((await call('PUT', '/api/sources', { passages: [] })).status, 200);
});
