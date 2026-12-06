// usage: node scripts/serve_player.mjs [folder] [--port N]
// Serves a built player folder (default: player) on this computer only (127.0.0.1) so you can look at it.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, serve } from './page.mjs';

const argv = process.argv.slice(2), pi = argv.indexOf('--port');
const port = pi >= 0 ? Number(argv[pi + 1]) : 4173;
const folder = path.resolve(ROOT, argv.find((a, i) => !a.startsWith('--') && (pi < 0 || i !== pi + 1)) || 'player');
if (!fs.existsSync(path.join(folder, 'index.html'))) { console.error(`no index.html in ${folder}: run  node scripts/build_player.mjs  first`); process.exit(1); }
try {
  const server = await serve(folder, null, port);
  console.log(`player: http://127.0.0.1:${server.address().port}/   (Ctrl+C to stop)`);
} catch (e) {
  console.error(e.code === 'EADDRINUSE' ? `port ${port} is in use: try  --port ${port + 1}` : String(e)); process.exit(1);
}
