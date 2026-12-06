// Opens the renderer in headless Chromium for capture.mjs, timeline.mjs and inspect.mjs.
// The local web server listens on 127.0.0.1 only and serves only render/, data/ and node_modules/
// with known file types; dotfiles such as .env are never served.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const DIRS = ['render', 'data', 'node_modules'];

function serve() {
  const server = http.createServer((req, res) => {
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); } catch { res.writeHead(400); return res.end(); }
    const p = path.resolve(ROOT, '.' + rel), parts = path.relative(ROOT, p).split(path.sep);
    const ok = p.startsWith(ROOT + path.sep) && DIRS.includes(parts[0]) && !parts.some((s) => s.startsWith('.')) && TYPES[path.extname(p)];
    if (!ok || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

export async function openPage(mode = 'split') {
  const server = await serve();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined,
    args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const close = async () => { await browser.close(); server.close(); };
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  // sources.json and player.json are optional files: their 404 is not an error
  page.on('console', (m) => { if (m.type() === 'error' && !/\/data\/(sources|player)\.json/.test(m.location().url || '')) console.error('[page]', m.text()); });
  await page.goto(`http://127.0.0.1:${server.address().port}/render/index.html?mode=${mode}`);
  await page.waitForFunction(() => window.ready || window.initError, null, { timeout: 180000 });
  const err = await page.evaluate(() => window.initError);
  if (err) { await close(); throw new Error(`renderer failed to start: ${err}`); }
  await page.evaluate(() => document.fonts.ready);
  return { page, close };
}
