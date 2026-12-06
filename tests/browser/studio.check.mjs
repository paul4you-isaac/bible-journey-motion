// usage: node tests/browser/studio.check.mjs
// Opens the studio on the ur test project (voice.py replaced by tests/fake_voice.py) and uses it like a person would.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PLUGIN = path.resolve(import.meta.dirname, '../..');
const dir = path.join(process.env.BJM_WORK || '/tmp/bjm-work', 'ur');
const P = (...a) => path.join(dir, ...a);
const { chromium } = await import(path.join(dir, 'node_modules/playwright/index.mjs'));
const PORT = 4392, BASE = `http://127.0.0.1:${PORT}`;
const realVoice = fs.readFileSync(path.join(PLUGIN, 'template/scripts/voice.py'));
const reset = () => {
  for (const f of ['data/sources.json', 'media', 'audio/narration/made.json', 'audio/narration/voice.json', 'audio/narration/removed', 'audio/voices', 'audio/mix.m4a', '.env']) fs.rmSync(P(f), { recursive: true, force: true });
  for (const f of fs.readdirSync(P('audio/narration'))) if (/\.mp3(\.txt)?$/.test(f)) fs.rmSync(P('audio/narration', f));
  fs.copyFileSync(path.join(PLUGIN, 'examples/ur-haran/lines.json'), P('audio/narration/lines.json'));
};
reset();
fs.copyFileSync(path.join(PLUGIN, 'tests/fake_voice.py'), P('scripts/voice.py'));
fs.writeFileSync(P('.env'), 'ELEVENLABS_API_KEY=test-key-not-real\n');
const proc = spawn('node', [path.join(PLUGIN, 'studio/server.mjs'), dir, '--port', String(PORT), '--no-open'], { env: { ...process.env, PY: process.env.PY || 'python3', FAKE_VOICE_DELAY: '1.2' }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined,
  args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  let cancelPrompt = false;
  page.on('dialog', (d) => (d.type() === 'prompt' && cancelPrompt ? d.dismiss() : d.accept(d.type() === 'prompt' ? '238' : undefined)));
  await page.goto(BASE + '/studio/');
  await page.waitForSelector('#icons .item');
  const frame = page.frameLocator('#preview');
  const inner = () => page.frames().find((f) => f.url().includes('/p/render/player.html'));
  await page.waitForFunction(() => { try { return !!document.querySelector('#preview').contentWindow.player; } catch { return false; } }, null, { timeout: 60000 });

  // sources: add a passage with HTML-looking text, save, see it as a card in the preview
  await page.click('#addPassage');
  await page.fill('#passages .item input[type=text]', '창 11:31');
  await page.fill('#passages .item textarea', '<b>데라가</b> 하란에 이르러 <img src=x onerror=alert(1)>');
  await page.click('#saveSources');
  await page.waitForFunction(() => document.querySelector('#sourcesMsg').textContent.includes('저장했습니다'));
  assert.equal(JSON.parse(fs.readFileSync(P('data/sources.json'), 'utf8')).passages[0].at.stop, '하란');
  await page.waitForFunction(() => { try { const w = document.querySelector('#preview').contentWindow; return !!w.player && w.JOURNEY; } catch { return false; } }, null, { timeout: 60000 });
  await inner().evaluate(() => window.player.seek(5200));
  assert.equal(await frame.locator('#card h3').textContent(), '창 11:31');
  assert.ok((await frame.locator('#card p').textContent()).includes('<b>데라가</b>'), 'text is shown as text');
  assert.equal(await inner().evaluate(() => document.querySelectorAll('#card img, #card b').length), 0);
  // a save the server refuses shows the reason and keeps what was typed
  await page.click('#addNote'); await page.click('#saveSources');
  await page.waitForFunction(() => document.querySelector('#sourcesMsg').classList.contains('err'));
  assert.match(await page.textContent('#sourcesMsg'), /관련 텍스트 1/);
  assert.equal(await page.inputValue('#passages .item input[type=text]'), '창 11:31');
  await page.click('#notes .item button:has-text("삭제")');

  // voice: choose and save, then make every line
  await page.click('#tabs button[data-tab=voice]');
  await page.click('#vSearch'); await page.waitForSelector('#voices .item');
  await page.click('#voices .item button:has-text("이 성우로")'); await page.click('#saveVoice');
  await page.waitForFunction(() => document.querySelector('#voiceMsg').textContent.includes('저장했습니다'));
  assert.equal(JSON.parse(fs.readFileSync(P('audio/narration/voice.json'), 'utf8')).voice, 'AAAAAAAAAAAAAAAAAAAA');
  // unsaved voice settings survive a job, and block the paid remake until saved
  await page.fill('#vName', '바꾼 이름'); await page.check('#voices .item input[type=checkbox]'); await page.click('#vSample');
  await page.waitForFunction(() => document.querySelector('#voiceMsg').textContent.includes('끝났습니다'), null, { timeout: 30000 });
  assert.equal(await page.inputValue('#vName'), '바꾼 이름');
  await page.click('#voiceAll'); await page.waitForFunction(() => document.querySelector('#voiceMsg').classList.contains('err'));
  await page.click('#saveVoice'); await page.waitForFunction(() => document.querySelector('#voiceMsg').textContent.includes('저장했습니다'));
  await page.click('#voiceAll');
  await page.waitForFunction(() => document.querySelector('#voiceMsg').textContent.includes('끝났습니다'), null, { timeout: 60000 });

  // script: edit a line, save, remake it; the length changes
  await page.click('#tabs button[data-tab=script]');
  const len = () => page.evaluate(() => document.querySelector('#lines .item .num').textContent);
  const before = await len(); assert.match(before, /길이/);
  assert.equal(await page.isDisabled('#saveLines'), true);
  // cancelling the km question changes nothing; typing keeps the cursor in the field
  const t0 = await page.inputValue('#lines .item input[type=number]');
  cancelPrompt = true; await page.click('#lines .item button:has-text("이 km에 맞추기")'); await page.waitForTimeout(400); cancelPrompt = false;
  assert.equal(await page.inputValue('#lines .item input[type=number]'), t0);
  assert.equal(await page.isDisabled('#saveLines'), true);
  await page.click('#lines .item textarea'); await page.keyboard.press('End'); await page.keyboard.type(' abc');
  assert.ok((await page.inputValue('#lines .item textarea')).endsWith(' abc'), 'every typed letter arrives');
  await page.fill('#lines .item textarea', '짧게.');
  assert.equal(await page.textContent('#lines .item .chip'), '문장이 바뀜');
  assert.equal(await page.isDisabled('#lines .item button:has-text("다시 만들기")'), true, 'save first');
  await page.click('#lines .item button:has-text("이 km에 맞추기")');
  await page.waitForFunction(() => Math.abs(Number(document.querySelector('#lines .item input[type=number]').value) - 43.4) < 0.3);
  await page.fill('#lines .item input[type=number]', '1');
  await page.click('#saveLines'); await page.waitForFunction(() => document.querySelector('#linesMsg').textContent.includes('저장했습니다'));
  assert.equal(await page.textContent('#lines .item .chip'), '문장이 바뀜');
  await page.click('#lines .item button:has-text("다시 만들기")');
  await page.waitForFunction(() => document.querySelector('#linesMsg').textContent.includes('끝났습니다'), null, { timeout: 30000 });
  assert.equal(await page.textContent('#lines .item .chip'), '음성 있음'); assert.notEqual(await len(), before);
  await page.click('#lines .item button:has-text("받아쓰기 확인")');
  await page.waitForFunction(() => document.querySelector('#lines .item .row:last-child .num').textContent.includes('같습니다'), null, { timeout: 30000 });

  // export: mix, then build
  await page.click('#tabs button[data-tab=export]');
  await page.click('#doMix'); await page.waitForFunction(() => document.querySelector('#expMsg').textContent.includes('믹스 만들기: 끝났습니다'), null, { timeout: 60000 });
  await page.click('#doBuild'); await page.waitForFunction(() => document.querySelector('#expMsg').textContent.includes('플레이어 만들기: 끝났습니다'), null, { timeout: 60000 });
  assert.ok(fs.existsSync(P('player/index.html')) && fs.existsSync(P('player/audio/mix.m4a')));
  assert.match(await page.textContent('#playerState'), /만들어 둔 플레이어/);
  // a page opened while a job runs follows it to the end
  await page.click('#tabs button[data-tab=script]'); await page.click('#lines .item button:has-text("다시 만들기")');
  await page.reload(); await page.waitForSelector('#icons .item');
  await page.waitForFunction(() => document.querySelector('#jobLabel').textContent.includes('끝났습니다'), null, { timeout: 15000 });
  await page.screenshot({ path: P('studio.png') });
  assert.deepEqual(errors, []);
  console.log('studio: ok');
} finally { await browser.close(); proc.kill(); reset(); fs.writeFileSync(P('scripts/voice.py'), realVoice); }
