// usage: node tests/browser/reading.check.mjs
// A reading scene (journey.js `reading`) stands between the opening and the journey: the journey waits, then goes on unchanged.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const dir = path.join(process.env.BJM_WORK || '/tmp/bjm-work', 'ur'), jf = path.join(dir, 'render/journey.js'), keep = fs.readFileSync(jf);
const { openPage } = await import(path.join(dir, 'scripts/page.mjs'));
const base = await (async () => { const { page, close } = await openPage('split'); try { return await page.evaluate(() => ({ J: window.JOURNEY, km: [0, 134, 135, 1500, 5399].map((f) => window.frameInfo(f).km) })); } finally { await close(); } })();
fs.writeFileSync(jf, keep + `
J.reading = { ref: '시험 1:1–2', seconds: 20, verses: [{ n: 1, t: 1, text: '첫째 절입니다.' }, { n: 2, t: 9, text: '둘째 절입니다.' }],
  tree: { nodes: [{ id: 'a', name: '아버지', x: 0.5, y: 0.2, at: [1, 0] }, { id: 'b', name: '아들', x: 0.5, y: 0.7, at: [2, 0.5], main: true, note: '메모', dimAt: [2, 0.9] }], links: [{ a: 'a', b: 'b', at: [2, 0.5] }] } };
`);
try {
  const { page, close } = await openPage('split');
  try {
    const R = 600, J = await page.evaluate(() => window.JOURNEY);
    assert.equal(J.totalFrames, 5400 + R); assert.equal(await page.evaluate(() => window.TOTAL_FRAMES), 6000);
    assert.deepEqual(J.chapters.map((c) => c.frame), base.J.chapters.map((c) => (c.frame > 135 ? c.frame + R : c.frame)), 'chapters move back by the length of the reading');
    const km = (f) => page.evaluate((f) => window.frameInfo(f).km, f);
    assert.equal(await km(134), base.km[1]); assert.equal(await km(135 + 300), base.km[2], 'the journey waits'); assert.equal(await km(1500 + R), base.km[3]); assert.equal(await km(5399 + R), base.km[4]);
    const at = (f) => page.evaluate((f) => { window.renderFrame(f); const o = (s) => Number(getComputedStyle(document.querySelector(s)).opacity);
      return { box: o('#reading'), v1: o('#reading p:nth-of-type(1)'), v2: o('#reading p:nth-of-type(2)'), n1: o('#reading .node:nth-of-type(1)'), n2: o('#reading .node.main'), link: o('#reading path'), title: o('#titlecard') }; }, f);
    let s = await at(0); assert.equal(s.box, 0); assert.equal(s.title, 1);
    s = await at(135 + 3 * 30); assert.equal(s.box, 1); assert.equal(s.title, 0); assert.equal(s.v1, 1); assert.equal(s.v2, 0); assert.equal(s.n1, 1); assert.equal(s.n2, 0); assert.equal(s.link, 0);
    s = await at(135 + 16 * 30); assert.equal(s.v1, 0.5); assert.equal(s.v2, 1); assert.equal(s.n2, 1); assert.equal(s.link, 1);
    s = await at(135 + 19.9 * 30 | 0); assert.ok(s.box < 0.05, String(s.box));
    s = await at(135 + R + 30); assert.equal(s.box, 0);
    assert.equal(await page.evaluate(() => document.querySelector('#reading sup').textContent), '1');
    const d = await page.evaluate(() => { const d = window.DBG(); return { n: d.km.length, r: d.r.filter(Boolean).length, w: d.w.slice(135, 735).some(Boolean) }; });
    assert.deepEqual(d, { n: 6000, r: 600, w: false });
  } finally { await close(); }
  console.log('reading: ok');
} finally { fs.writeFileSync(jf, keep); }
