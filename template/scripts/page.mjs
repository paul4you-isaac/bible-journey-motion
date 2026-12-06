// Opens the renderer in headless Chromium for capture.mjs, timeline.mjs and inspect.mjs.
// The local web server listens on 127.0.0.1 only and serves only render/, data/, node_modules/, audio/ and media/
// with known file types; dotfiles such as .env are never served.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.m4a': 'audio/mp4' };
const DIRS = ['render', 'data', 'node_modules', 'audio', 'media'];

// Static file server on 127.0.0.1. dirs = the top folders that may be read; null = the whole root.
// Files and folders that start with a dot are never served. Range requests work, so audio can seek.
export function serve(root = ROOT, dirs = DIRS, port = 0) {
  const server = http.createServer((req, res) => {
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); } catch { res.writeHead(400); return res.end(); }
    if (rel.endsWith('/')) rel += 'index.html';
    const p = path.resolve(root, '.' + rel), parts = path.relative(root, p).split(path.sep), type = TYPES[path.extname(p).toLowerCase()];
    const ok = p.startsWith(root + path.sep) && (!dirs || dirs.includes(parts[0])) && !parts.some((s) => s.startsWith('.')) && type;
    if (!ok || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404); return res.end(); }
    const size = fs.statSync(p).size, head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      const a = m[1] ? +m[1] : Math.max(0, size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
      if (a > b || a >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
      res.writeHead(206, { ...head, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 });
      return fs.createReadStream(p, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { ...head, 'Content-Length': size });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', () => resolve(server)); });
}

// path: the page to open (the renderer, or render/player.html). viewport: window size (the renderer needs 1920x1080).
// root, dirs: what to serve (default: this project). query: extra URL parameters, such as 'quality=light'.
export async function openPage(mode = 'split', { path: pagePath = '/render/index.html', viewport = { width: 1920, height: 1080 }, root = ROOT, dirs = DIRS, query = '' } = {}) {
  const server = await serve(root, dirs);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined,
    args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const close = async () => { await browser.close(); server.close(); };
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  // sources.json, player.json and sat_light.jpg are optional files: their 404 is not an error
  page.on('console', (m) => { if (m.type() === 'error' && !/\/data\/(sources\.json|player\.json|sat_light\.jpg)/.test(m.location().url || '')) console.error('[page]', m.text()); });
  await page.goto(`http://127.0.0.1:${server.address().port}${pagePath}?mode=${mode}${query ? '&' + query : ''}`);
  await page.waitForFunction(() => window.ready || window.initError, null, { timeout: 180000 });
  const err = await page.evaluate(() => window.initError);
  if (err) { await close(); throw new Error(`renderer failed to start: ${err}`); }
  await page.evaluate(() => document.fonts.ready);
  return { page, close };
}
