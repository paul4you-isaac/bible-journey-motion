// usage: node tests/browser/player.check.mjs <ur|nz>
// Drives render/player.html in a test project: control bar, keyboard, cards, phone layout, audio sync.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const name = process.argv[2];
const dir = path.join(process.env.BJM_WORK || '/tmp/bjm-work', name);
const { openPage } = await import(path.join(dir, 'scripts/page.mjs'));
const lastStop = name === 'ur' ? '하란' : '베들레헴';
const files = { player: path.join(dir, 'data/player.json'), sources: path.join(dir, 'data/sources.json'), audio: path.join(dir, 'audio/mix_test.m4a') };
const writePlayer = (audio) => fs.writeFileSync(files.player, JSON.stringify({ audio,
  lines: [{ t: 1, dur: 5, text: '첫 줄 자막입니다.' }, { t: 100, dur: 4, text: '둘째 줄 자막입니다.' }] }));

function tools(page) {
  const ev = (fn, arg) => page.evaluate(fn, arg);
  return {
    click: (s) => page.click(s), wait: (ms) => page.waitForTimeout(ms), key: (k) => page.keyboard.press(k),
    frame: () => ev(() => window.player.frame), playing: () => ev(() => window.player.playing), rate: () => ev(() => window.player.rate),
    seek: (f) => ev((f) => window.player.seek(f), f),
    visible: (s) => ev((s) => { const e = document.querySelector(s); return !!e && e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden'; }, s),
    text: (s) => ev((s) => document.querySelector(s).textContent, s),
    box: (s) => ev((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height }; }, s),
    setRange: (s, v) => ev(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, [s, v]),
    J: () => ev(() => window.JOURNEY),
  };
}

async function desktop() {
  const { page, close } = await openPage('split', { path: '/render/player.html', viewport: { width: 1280, height: 800 } });
  const T = tools(page);
  await page.waitForFunction(() => window.player, null, { timeout: 30000 });
  try {
    const J = await T.J();
    assert.equal(await T.playing(), false); assert.ok(await T.visible('#bigPlay')); assert.equal(await T.visible('#btnSound'), false);
    assert.ok(await T.visible('#btnSubs')); assert.equal(await T.visible('#info'), false);
    await T.click('#bigPlay'); await T.wait(1000);
    assert.ok(await T.playing()); assert.equal(await T.visible('#bigPlay'), false);
    let f = await T.frame(); assert.ok(f >= 15 && f <= 45, `about one second of clock playback, got frame ${f}`);
    // with a mouse the bar hides while playing, shows when the pointer is at the bottom, hides again when it leaves
    const barTop = () => page.evaluate(() => Math.round(document.querySelector('#bar').getBoundingClientRect().top));
    await page.mouse.move(640, 300); await T.wait(400); assert.ok(await barTop() >= 800, 'bar hidden while playing');
    assert.equal(await page.evaluate(() => Math.round(document.querySelector('#stageWrap').getBoundingClientRect().height)), 720, 'the picture takes the whole window');
    await page.mouse.move(640, 790); await T.wait(400); assert.ok(await barTop() < 800, 'bar back with the pointer at the bottom');
    await page.mouse.move(640, 300); await T.wait(400); assert.ok(await barTop() >= 800, 'bar gone again');
    await page.mouse.move(640, 790); await T.wait(400);
    await T.click('#btnPlay'); const f0 = await T.frame(); await T.wait(300); assert.equal(await T.frame(), f0);
    await T.click('#btnNext'); assert.equal(await T.frame(), J.chapters[1].frame);
    await T.click('#btnNext'); assert.equal(await T.frame(), J.chapters[2].frame);
    await T.click('#btnPrev'); assert.equal(await T.frame(), J.chapters[1].frame);   // just entered a chapter: previous goes one back
    await T.click('#btnFirst'); assert.equal(await T.frame(), 0);
    await T.setRange('#seek', 3000); assert.equal(await T.frame(), 3000); assert.ok((await T.text('#time')).startsWith('1:40'));
    assert.equal(await page.evaluate(() => window.lastFrame), 3000);
    await T.seek(3020); assert.ok(await T.visible('#subs')); assert.equal(await T.text('#subs'), '둘째 줄 자막입니다.');
    await T.click('#btnSubs'); assert.equal(await T.visible('#subs'), false); await T.click('#btnSubs');
    await T.click('#btnSpeed'); assert.equal(await T.rate(), 1.5);
    await T.click('#btnMode'); assert.equal(await page.evaluate(() => document.body.classList.contains('integrated')), true);
    await T.key('Space'); assert.ok(await T.playing()); await T.key('Space'); assert.equal(await T.playing(), false);
    assert.equal(await page.evaluate(() => document.body.classList.contains('integrated')), true);   // Space did not also press the focused button
    await T.seek(J.chapters[1].frame + 200); await T.key('ArrowRight'); assert.equal(await T.frame(), J.chapters[2].frame);
    await T.key('ArrowLeft'); assert.equal(await T.frame(), J.chapters[1].frame);
    await T.seek(5200); assert.ok(await T.visible('#card')); assert.equal(await T.text('#card h3'), '시 1:1');
    await page.screenshot({ path: path.join(dir, 'player_desktop.png') });
    await T.seek(5399); assert.equal(await T.visible('#card'), false);   // the closing verse has the screen
    await T.seek(10); assert.equal(await T.visible('#card'), false);
    // moving while playing at 2x
    await T.click('#btnSpeed'); assert.equal(await T.rate(), 2);
    await page.evaluate(() => window.player.play()); await T.seek(2000); await T.wait(500);
    f = await T.frame(); assert.ok(f >= 2015 && f <= 2050, `2x for half a second from 2000, got ${f}`);
    await page.evaluate(() => window.player.pause());
    await T.click('#btnSpeed'); assert.equal(await T.rate(), 1);
    // end of the journey: playback stops on the last frame, play starts over
    await T.seek(5395); await page.evaluate(() => window.player.play()); await T.wait(600);
    assert.equal(await T.frame(), 5399); assert.equal(await T.playing(), false);
    // the slider can be grabbed where the thumb is, also when a chapter mark sits right above it
    await T.seek(J.chapters[1].frame);
    const hit = await page.evaluate((fr) => { const s = document.querySelector('#seek'), r = s.getBoundingClientRect(), t = document.querySelector('#ticks').getBoundingClientRect();
      const e = document.elementFromPoint(t.left + t.width * fr, r.top + r.height / 2); return e && e.id; }, J.chapters[1].frame / 5399);
    assert.equal(hit, 'seek');
    const cn = await page.evaluate(() => [document.querySelectorAll('#ticks .tick.chap').length, document.querySelectorAll('#ticks .tick.place').length]);
    assert.deepEqual(cn, name === 'ur' ? [5, 0] : [10, 7]);
  } finally { await close(); }
}

async function phone() {
  const { page, close } = await openPage('split', { path: '/render/player.html', viewport: { width: 375, height: 812 } });
  const T = tools(page);
  await page.waitForFunction(() => window.player, null, { timeout: 30000 });
  try {
    assert.equal(await page.evaluate(() => document.body.classList.contains('integrated')), true);
    assert.ok(await T.visible('#info'));
    await T.seek(5399); assert.ok(await T.visible('#card'));
    const bar = await T.box('#bar'), card = await T.box('#card');
    assert.ok(bar.l >= 0 && bar.r <= 375.5 && card.l >= 0 && card.r <= 375.5);
    assert.ok(card.b <= bar.t + 0.5, `card (bottom ${card.b}) must not go under the bar (top ${bar.t})`);
    assert.ok(card.h <= 812 * 0.3 + 1, `card height ${card.h}`);
    assert.ok(bar.b <= 812.5);
    const hs = await page.evaluate(() => [...document.querySelectorAll('#bar button:not(.tick)')].filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect().height));
    assert.ok(hs.length >= 6 && hs.every((h) => h >= 44), `button heights ${hs}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 375);
    assert.ok((await T.text('#info')).includes('km'));
    await page.screenshot({ path: path.join(dir, `player_phone.png`) });
  } finally { await close(); }
}

async function sound() {
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '180', '-c:a', 'aac', files.audio]);
  writePlayer('audio/mix_test.m4a');
  const { page, close } = await openPage('split', { path: '/render/player.html', viewport: { width: 1280, height: 800 } });
  const T = tools(page);
  await page.waitForFunction(() => window.player, null, { timeout: 30000 });
  try {
    assert.ok(await T.visible('#btnSound'));
    await T.click('#bigPlay'); await T.wait(2000);
    await page.mouse.move(640, 790); await T.wait(400);
    let d = await page.evaluate(() => [window.player.frame, document.querySelector('audio').currentTime, document.querySelector('audio').paused]);
    assert.equal(d[2], false, 'audio is playing'); assert.ok(Math.abs(d[0] - d[1] * 30) <= 2, `frame ${d[0]} vs audio ${d[1]}`);
    await T.seek(3000); await page.waitForFunction(() => document.querySelector('audio').currentTime > 100.3, null, { timeout: 8000 });
    d = await page.evaluate(() => [window.player.frame, document.querySelector('audio').currentTime]);
    assert.ok(d[1] > 100 && Math.abs(d[0] - d[1] * 30) <= 2, `after seek: frame ${d[0]} vs audio ${d[1]}`);
    // 2x with sound, then a jump: picture and sound stay together
    await T.click('#btnSpeed'); await T.click('#btnSpeed'); assert.equal(await T.rate(), 2);
    await T.setRange('#seek', 1200); await page.waitForFunction(() => document.querySelector('audio').currentTime > 40.6, null, { timeout: 8000 });
    d = await page.evaluate(() => [window.player.frame, document.querySelector('audio').currentTime, document.querySelector('audio').playbackRate]);
    assert.equal(d[2], 2); assert.ok(d[1] < 45 && Math.abs(d[0] - d[1] * 30) <= 3, `2x after seek: frame ${d[0]} vs audio ${d[1]}`);
    await T.click('#btnSound'); assert.equal(await page.evaluate(() => document.querySelector('audio').muted), true);
  } finally { await close(); }
}

try {
  writePlayer(null);
  fs.writeFileSync(files.sources, JSON.stringify({ passages: [{ id: 'p1', ref: '시 1:1', text: '복 있는 사람은 '.repeat(250), at: { stop: lastStop } }],
    notes: [{ id: 'n1', title: '없는 곳', text: 'x', at: { stop: '없는곳' } }] }));
  await desktop(); await phone(); await sound();
  console.log(`player ${name}: ok`);
} finally { for (const f of Object.values(files)) fs.rmSync(f, { force: true }); }
