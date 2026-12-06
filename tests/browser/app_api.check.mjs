// usage: node tests/browser/app_api.check.mjs <ur|nz> [--sources]
// Checks the renderer's player API (window.JOURNEY, frameInfo, setMode) in a test project made by tests/make_projects.sh.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const [name, opt] = process.argv.slice(2);
const dir = path.join(process.env.BJM_WORK || '/tmp/bjm-work', name);
const { openPage } = await import(path.join(dir, 'scripts/page.mjs'));
const srcFile = path.join(dir, 'data/sources.json');

async function api() {
  const { page, close } = await openPage('split');
  try {
    const J = await page.evaluate(() => window.JOURNEY);
    const info = (f) => page.evaluate((f) => window.frameInfo(f), f);
    assert.equal(J.totalFrames, 5400); assert.equal(J.fps, 30);
    assert.equal(J.chapters[0].frame, 0);
    assert.equal(typeof J.title, 'string');
    if (name === 'ur') {
      assert.deepEqual(J.chapters.map((c) => c.name), ['우르', '바빌론', '데이르에조르', '라카', '하란']);
      assert.ok(Math.abs(J.chapters[1].frame - Math.round(43.47 * 30)) <= 3, `chapter 1 frame ${J.chapters[1].frame}`);
      assert.equal((await info(0)).chapter, 0); assert.equal((await info(5399)).chapter, 4);
      assert.equal(Math.round((await info(5399)).km), 999); assert.equal((await info(5399)).elev, 366);
      assert.equal((await info(5399)).caption, '하란에 이르러 거기 거류하다');
      assert.deepEqual(J.places.map((p) => p.frame), J.chapters.map((c) => c.frame));
      assert.equal(J.places[1].icon, null);
    } else {
      assert.equal(J.chapters.length, 10); assert.equal(J.chapters[1].name, '둘째 날');
      assert.ok(Math.abs(J.chapters[1].frame - Math.round(24.63 * 30)) <= 3, `chapter 1 frame ${J.chapters[1].frame}`);
      assert.equal(J.places.length, 7);
      assert.equal((await info(5399)).chapter, 9);
    }
    // title scene: journeys that set titleCard open on it; it is gone before the walk starts
    const card = (f) => page.evaluate((f) => { window.renderFrame(f); const c = document.querySelector('#titlecard'); return c ? { op: Number(getComputedStyle(c).opacity), text: [...c.children].map((x) => x.textContent) } : null; }, f);
    if (name === 'ur') {
      const c0 = await card(0); assert.deepEqual(c0.text, ['아브람의 우르 – 하란 여정', '유프라테스강을 따라 하란으로', '창세기 11장 27-32절']); assert.equal(c0.op, 1);
      assert.equal((await card(90)).op, 1); const mid = (await card(120)).op; assert.ok(mid > 0 && mid < 1, String(mid)); assert.equal((await card(140)).op, 0); assert.equal((await card(5300)).op, 0);
    } else assert.equal(await card(0), null);
    await page.evaluate(() => window.renderFrame(1500));
    assert.equal(await page.evaluate(() => window.lastFrame), 1500);
    await page.evaluate(() => window.setMode('integrated'));
    assert.equal(await page.evaluate(() => document.body.classList.contains('integrated')), true);
    assert.equal(await page.evaluate(() => document.querySelector('#gl').width), 1920);
    assert.equal(await page.evaluate(() => window.lastFrame), 1500);
    await page.evaluate(() => window.setMode('split'));
    assert.equal(await page.evaluate(() => document.body.classList.contains('integrated')), false);
    assert.equal(await page.evaluate(() => document.querySelector('#gl').width), 1160);
  } finally { await close(); }
}

async function sources() {
  const second = name === 'ur' ? '바빌론' : '벳스안';
  try {
    fs.writeFileSync(srcFile, JSON.stringify({ icons: { [second]: 'media/x.png' },
      passages: [{ id: 'p1', ref: '시 1:1', text: '첫 줄\n둘째 줄', at: { stop: second }, endCard: true }] }));
    let { page, close } = await openPage('split');
    try {
      assert.equal(await page.evaluate(() => !!document.querySelector('#stops li:nth-child(2) img')), true);
      assert.equal(await page.evaluate(() => document.querySelector('#stops li:nth-child(2) img').getAttribute('src')), '../media/x.png');
      assert.equal(await page.evaluate(() => !!document.querySelector('#stops li:nth-child(1) img')), false);
      assert.equal(await page.evaluate(() => document.querySelectorAll('#labels .stop img').length), 1);
      assert.equal(await page.evaluate(() => document.querySelector('#endcard p').textContent), '“첫 줄둘째 줄”');
      assert.equal(await page.evaluate(() => document.querySelectorAll('#endcard p br').length), 1);
      assert.equal(await page.evaluate(() => document.querySelector('#endcard span').textContent), '시 1:1');
      assert.equal(await page.evaluate(() => window.JOURNEY.places[1].icon), 'media/x.png');
    } finally { await close(); }
    for (const bad of ['{', JSON.stringify({ passages: 'x', notes: 3, icons: 'y' }), JSON.stringify({ passages: { endCard: true }, icons: [1] }), '[1]', 'null']) {
      fs.writeFileSync(srcFile, bad);                    // broken or odd file: the renderer must still start
      ({ page, close } = await openPage('split'));
      try { assert.equal(await page.evaluate(() => window.ready), true, bad); } finally { await close(); }
    }
  } finally { fs.rmSync(srcFile, { force: true }); }
}

await (opt === '--sources' ? sources() : api());
console.log(`app_api ${name}${opt ? ' ' + opt : ''}: ok`);
