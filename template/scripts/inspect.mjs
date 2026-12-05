// usage: node scripts/inspect.mjs   every 5 s: km, climb-camera amount (0-1), nightness (0-1)
import { openPage } from './page.mjs';
const { page: pg, close } = await openPage();
const d = await pg.evaluate(() => window.DBG());
console.log('frames', d.km.length);
for (let f = 0; f < d.km.length; f += 150) console.log(`t=${(f / 30).toFixed(0)}s km=${d.km[f].toFixed(1)} climb=${d.a[f].toFixed(2)} night=${d.n[f].toFixed(2)}`);
let mx = 0, mf = 0; d.a.forEach((v, i) => { if (v > mx) { mx = v; mf = i; } }); console.log('max climb', mx.toFixed(2), 'frame', mf, 'km', d.km[mf].toFixed(1));
await close();
