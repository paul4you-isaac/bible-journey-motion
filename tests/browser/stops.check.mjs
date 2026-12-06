// usage: node tests/browser/stops.check.mjs
// Two opening scenes (reading as a list), a reading at a named stop (stopReadings), a longer stay (stopHolds) and a verse band (bands).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const dir = path.join(process.env.BJM_WORK || '/tmp/bjm-work', 'ur'), jf = path.join(dir, 'render/journey.js'), keep = fs.readFileSync(jf);
const { openPage } = await import(path.join(dir, 'scripts/page.mjs'));
const base = await (async () => { const { page, close } = await openPage('split'); try { return await page.evaluate(() => window.JOURNEY); } finally { await close(); } })();
const stop = base.places[1];
fs.writeFileSync(jf, keep + `
J.reading = [{ ref: 'A', seconds: 10, verses: [{ n: 1, t: 1, text: 'one' }] }, { ref: 'B', seconds: 6, verses: [{ n: 2, t: 1, text: 'two' }] }];
J.stopReadings = [{ stop: '${stop.name}', ref: 'C', seconds: 8, verses: [{ n: 3, t: 1.5, text: 'three' }] }, { stop: 'nowhere', seconds: 5, verses: [{ n: 9, t: 1, text: 'x' }] }];
J.bands = [{ stop: '${stop.name}', seconds: 4, n: 4, text: 'four', ref: 'D' }];
`);
try {
  const { page, close } = await openPage('split');
  try {
    const J = await page.evaluate(() => window.JOURNEY);
    assert.equal(J.totalFrames, 5400 + 300 + 180 + 240);
    assert.equal(J.places[1].frame, stop.frame + 480, 'the stop moves back by the two opening scenes only');
    assert.equal(J.places[2].frame, base.places[2].frame + 480 + 240, 'later stops also wait for the reading at the stop');
    const at = (f) => page.evaluate((f) => { window.renderFrame(f); const o = (e) => Number(getComputedStyle(e).opacity); const b = [...document.querySelectorAll('.reading')];
      return { box: Object.fromEntries(b.map((e) => [e.querySelector('h2').textContent, o(e)])), band: o(document.querySelector('.band')), km: window.frameInfo(f).km }; }, f);
    assert.equal(await page.evaluate(() => document.querySelectorAll('.reading').length), 3);
    let s = await at(135 + 150); assert.deepEqual(s.box, { A: 1, B: 0, C: 0 });
    s = await at(135 + 300 + 90); assert.deepEqual(s.box, { A: 0, B: 1, C: 0 });
    const P = stop.frame + 480 + 18;                    // the stop reading begins 18 frames after the arrival
    s = await at(P - 1); assert.equal(s.box.C, 0);
    s = await at(P + 120); assert.equal(s.box.C, 1); assert.equal(s.band, 0); assert.equal(s.km, stop.km);
    s = await at(P + 240 + 5); assert.equal(s.box.C, 0); assert.equal(s.km, stop.km, 'still in the hold after the reading');
    const d = await page.evaluate(() => { const d = window.DBG(); return { n: d.km.length, r: d.r.filter(Boolean).length, w: d.w }; });
    assert.equal(d.n, J.totalFrames); assert.equal(d.r, 720);
    const leave = d.w.findIndex((w, f) => w && f > P + 240);
    s = await at(leave + 60); assert.equal(s.band, 1); s = await at(leave + 130); assert.equal(s.band, 0);
  } finally { await close(); }
  fs.writeFileSync(jf, keep + `\nJ.stopHolds = { '${stop.name}': 12.6 };\n`);
  const { page: p2, close: c2 } = await openPage('split');
  try {
    const d = await p2.evaluate(() => window.DBG());
    assert.equal(d.km.length, 5400, 'a longer stay does not change the length');
    const held = d.km.filter((k, f) => Math.abs(k - stop.km) < 0.01 && !d.w[f]).length;
    assert.ok(Math.abs(held - 12.6 * 30) <= 3, String(held));
  } finally { await c2(); }
  console.log('stops: ok');
} finally { fs.writeFileSync(jf, keep); }
