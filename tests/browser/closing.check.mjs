// usage: node tests/browser/closing.check.mjs
// An end reading (journey.js `endReading`) holds the end card after the journey: the video gets longer, the journey itself does not change.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const dir = path.join(process.env.BJM_WORK || '/tmp/bjm-work', 'ur'), jf = path.join(dir, 'render/journey.js'), keep = fs.readFileSync(jf);
const { openPage } = await import(path.join(dir, 'scripts/page.mjs'));
const base = await (async () => { const { page, close } = await openPage('split'); try { return await page.evaluate(() => ({ J: window.JOURNEY, km: [0, 1500, 5399].map((f) => window.frameInfo(f).km) })); } finally { await close(); } })();
fs.writeFileSync(jf, keep + `
J.endReading = { ref: '시험 1:3–4', seconds: 10, verses: [{ n: 3, t: 2, text: '셋째 절입니다.' }, { n: 4, t: 9, text: '넷째 절입니다.' }] };
`);
try {
  const { page, close } = await openPage('split');
  try {
    const J = await page.evaluate(() => window.JOURNEY);
    assert.equal(J.totalFrames, 5700); assert.equal(await page.evaluate(() => window.TOTAL_FRAMES), 5700);
    assert.deepEqual(J.chapters.map((c) => c.frame), base.J.chapters.map((c) => c.frame), 'chapters stay');
    const km = (f) => page.evaluate((f) => window.frameInfo(f).km, f);
    assert.equal(await km(1500), base.km[1]); assert.equal(await km(5399), base.km[2]); assert.equal(await km(5699), base.km[2], 'the journey stays at its end');
    const at = (f) => page.evaluate((f) => { window.renderFrame(f); const o = (s) => Number(getComputedStyle(document.querySelector(s)).opacity);
      return { card: o('#endcard'), v1: o('#endcard p i:nth-of-type(1)'), v2: o('#endcard p i:nth-of-type(2)') }; }, f);
    const E = Math.round((180 - 5.6) * 30);          // the end card starts to appear here; t counts from here
    let s = await at(E - 30); assert.equal(s.card, 0);
    s = await at(E + 45); assert.equal(s.card, 1); assert.equal(s.v1, 0.4); assert.equal(s.v2, 0.4);
    s = await at(E + 4 * 30); assert.equal(s.v1, 1); assert.equal(s.v2, 0.4);
    s = await at(E + 11 * 30); assert.equal(s.v1, 0.6); assert.equal(s.v2, 1);
    s = await at(5699); assert.equal(s.card, 1); assert.equal(s.v2, 1);
    assert.equal(await page.evaluate(() => document.querySelector('#endcard sup').textContent), '3');
    assert.equal(await page.evaluate(() => document.querySelector('#endcard span').textContent), '시험 1:3–4');
    const d = await page.evaluate(() => { const d = window.DBG(); return { n: d.km.length, e: d.e.filter(Boolean).length, w: d.w.slice(5400).some(Boolean) }; });
    assert.deepEqual(d, { n: 5700, e: 300, w: false });
  } finally { await close(); }
  console.log('closing: ok');
} finally { fs.writeFileSync(jf, keep); }
