// usage: node scripts/timeline.mjs [km km ...]
// Prints the walk, hold and night blocks, writes data/timeline.json and data/kmAt.json,
// and for each km given prints the first second the walkers reach it (for narration timing).
import fs from 'node:fs';
import path from 'node:path';
import { openPage, ROOT } from './page.mjs';
const { page: pg, close } = await openPage();
const d = await pg.evaluate(() => window.DBG());
const flyEnd = await pg.evaluate(() => window.FLY_END);
const out = []; let cur = null;
for (let f = 0; f < d.km.length; f++) {
  const kind = d.e?.[f] ? 'closing' : d.r?.[f] ? 'reading' : d.w[f] ? 'walk' : (f < flyEnd * 30 ? 'intro' : d.n[f] > 0.5 ? 'night' : 'hold');
  if (!cur || cur.kind !== kind) { if (cur) out.push(cur); cur = { kind, d: d.d[f], t0: f / 30, k0: d.km[f] }; }
  cur.t1 = (f + 1) / 30; cur.k1 = d.km[f];
}
out.push(cur);
const rows = out.filter((x) => x.kind !== 'trans').map((x) => ({ ...x, t0: +x.t0.toFixed(2), t1: +x.t1.toFixed(2), k0: +x.k0.toFixed(1), k1: +x.k1.toFixed(1) }));
fs.writeFileSync(path.join(ROOT, 'data/kmAt.json'), JSON.stringify(d.km.map((v) => +v.toFixed(2))));
fs.writeFileSync(path.join(ROOT, 'data/timeline.json'), JSON.stringify(rows, null, 1));
rows.forEach((x) => console.log(`${x.kind.padEnd(6)} day${x.d + 1}  ${x.t0}–${x.t1}s (${(x.t1 - x.t0).toFixed(1)}s)  km ${x.k0}–${x.k1}`));
for (const k of process.argv.slice(2).map(Number)) {
  const f = d.km.findIndex((v) => v >= k); console.log(`km ${k} -> ${f < 0 ? 'never' : (f / 30).toFixed(1) + ' s'}`);
}
await close();
