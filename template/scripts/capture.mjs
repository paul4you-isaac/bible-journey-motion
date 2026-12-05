// usage: node scripts/capture.mjs <mode split|integrated> <out.mp4 | stills-dir> [frame,frame,...]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { openPage } from './page.mjs';

const [mode = 'split', out = 'out.mp4', list] = process.argv.slice(2);
const { page, close } = await openPage(mode);
const total = await page.evaluate(() => window.TOTAL_FRAMES);
console.log('renderer', await page.evaluate(() => {
  const gl = document.querySelector('#gl').getContext('webgl2'); const d = gl.getExtension('WEBGL_debug_renderer_info');
  return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'n/a'; }), 'frames', total);

const t0 = Date.now();
if (list) {
  fs.mkdirSync(out, { recursive: true });
  for (const f of list.split(',').map(Number)) {
    await page.evaluate((f) => window.renderFrame(f), f);
    await page.screenshot({ path: path.join(out, `${mode}_${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 88 });
  }
} else {
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const exited = new Promise((r) => ff.on('close', r));
  for (let f = 0; f < total; f++) {
    await page.evaluate((f) => window.renderFrame(f), f);
    const buf = await page.screenshot({ type: 'jpeg', quality: 95 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 60 === 0) console.log(`frame ${f}/${total}  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  ff.stdin.end();
  const code = await exited;
  if (code !== 0) { await close(); console.error(`ffmpeg failed (exit ${code}); ${out} is not usable`); process.exit(1); }
}
console.log('done in', ((Date.now() - t0) / 1000).toFixed(1), 's');
await close();
