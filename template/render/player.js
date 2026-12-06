// Player: plays the renderer (app.js) in the browser. The clock is the audio when there is one, a timer when there is not.
// The arithmetic lives in player-core.js. Fixed element ids (#bar, #btnPlay, #seek, ...) and window.player are used by
// the tests and by the studio.
import { J } from './journey.js';
import { chapterIndexAt, prevTarget, nextTarget, lineAt, resolveCards, cardAt, fmtTime } from './player-core.js';

const UP = '../';                      // project root as seen from this page (build_player.mjs rewrites this line)
const $ = (s) => document.querySelector(s);
const getJSON = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const PLAY = 'M8 5v14l11-7z', PAUSE = 'M6 5h4v14H6zM14 5h4v14h-4z';
const SOUND = 'M4 9v6h4l5 4V5L8 9zM16 8.5a4.5 4.5 0 0 1 0 7v-7z', MUTED = 'M4 9v6h4l5 4V5L8 9zM15.5 9.4l1.4-1.4 2.1 2.1L21.1 8l1.4 1.4-2.1 2.1 2.1 2.1-1.4 1.4-2.1-2.1-2.1 2.1-1.4-1.4 2.1-2.1z';

const wrap = $('#stageWrap'), stage = $('#stage'), seek = $('#seek');
let JN = null, fps = 30, last = 0, shown = -1;
let playing = false, rate = 1, clockT = 0, clockAt = 0, audio = null, dragging = false;
let lines = [], cards = [], cardSpan = Infinity, subsOn = true, hinted = false, lastCard = null;

function fit() {                       // scale the fixed 1920x1080 stage into the space above the bar
  document.body.classList.toggle('narrow', innerWidth < 700);
  document.body.classList.toggle('badge', !!document.querySelector('script[data-nf-variant="public"]'));   // a host badge sits in the bottom right corner (Netlify free plan): the bar moves up to clear it
  // with a mouse the bar hides while playing (it comes back when the pointer is at the bottom), so the picture gets the whole window
  const auto = innerWidth >= 700 && matchMedia('(hover: hover) and (pointer: fine)').matches;
  document.body.classList.toggle('autohide', auto);
  const w = Math.max(160, Math.min(innerWidth, (innerHeight - (auto && playing ? 0 : $('#bar').offsetHeight)) * 16 / 9));
  wrap.style.width = w + 'px'; wrap.style.height = (w * 9 / 16) + 'px';
  stage.style.transform = `scale(${w / 1920})`;
}

const audioLive = () => audio && playing && !audio.paused && !audio.ended;
function now() {                       // current time in seconds
  const n = performance.now();
  if (audioLive()) clockT = audio.currentTime;
  else if (playing) clockT += (n - clockAt) / 1000 * rate;
  clockAt = n;
  return clockT;
}

function draw(f) {
  window.renderFrame(f); shown = f;
  const info = window.frameInfo(f), t = f / fps, ch = JN.chapters[info.chapter];
  if (!dragging) seek.value = f;
  seek.style.setProperty('--p', (f / last * 100) + '%');
  seek.setAttribute('aria-valuetext', `${fmtTime(t)}, ${ch ? ch.name : ''}`);
  $('#time').textContent = `${fmtTime(t)} / ${fmtTime(JN.totalFrames / fps)}`;
  document.querySelectorAll('#ticks .tick.chap').forEach((el, i) => el.classList.toggle('now', i === info.chapter));
  $('#info b').textContent = `${ch ? ch.name + ' · ' : ''}해발 ${info.elev.toLocaleString('en-US')} m · ${Math.round(info.km).toLocaleString('en-US')} km`;
  $('#info span').textContent = info.caption;
  // on a wide window a verse on the picture (reading scene, verse band, closing verse) has the screen: the card and the
  // subtitle, which would repeat it, step aside
  const lit = (sel) => [...document.querySelectorAll(sel)].some((el) => Number(el.style.opacity) > 0.05);
  const verse = !document.body.classList.contains('narrow') && lit('.reading, .band, #endcard');
  const line = subsOn && !verse ? lineAt(lines, t) : null;
  $('#subs').hidden = !line; if (line) $('#subs').textContent = line.text;
  const card = verse || info.km < 0.05 ? null : cardAt(cards, info.km, cardSpan);   // no card before the walkers set out
  if (card !== lastCard) {
    lastCard = card; const el = $('#card'); el.hidden = !card;
    if (card) { el.className = card.kind; el.querySelector('h3').textContent = card.title; el.querySelector('p').textContent = card.text; el.scrollTop = 0; }
  }
}

function setPlaying(v) {
  playing = v; document.body.classList.toggle('playing', v); fit();
  $('#btnPlay .ip').setAttribute('d', v ? PAUSE : PLAY);
  $('#btnPlay').setAttribute('aria-label', v ? '멈춤' : '재생');
}
function play() {
  if (!JN || playing) return;
  if (shown >= last) seekTo(0);
  $('#bigPlay').hidden = true;
  clockAt = performance.now(); setPlaying(true);
  if (audio) {
    if (Math.abs(audio.currentTime - clockT) > 0.05) audio.currentTime = clockT;
    audio.playbackRate = rate;
    audio.play().catch(() => {});      // refused (no user gesture yet, or a broken file): the timer keeps the picture moving
  }
  if (!hinted && innerWidth < 700 && innerHeight > innerWidth) {
    hinted = true; $('#hint').hidden = false; setTimeout(() => { $('#hint').hidden = true; }, 4000);
  }
}
function pause() {
  if (!playing) return;
  const f = Math.min(last, Math.floor(now() * fps + 1e-6));
  setPlaying(false);
  if (audio) audio.pause();
  if (f !== shown) draw(f);              // the picture stops on the frame the clock stopped on
}
function seekTo(frame) {
  if (!JN) return;
  const f = clamp(Math.round(Number(frame) || 0), 0, last);
  clockT = f / fps; clockAt = performance.now();
  if (audio) { try { audio.currentTime = Math.min(clockT, Math.max(0, (audio.duration || 1e9) - 0.05)); } catch { /* not seekable yet */ } }
  draw(f);
}
function loop() {
  let f = Math.floor(now() * fps + 1e-6);
  if (f >= last) { f = last; if (playing) pause(); }
  if (f !== shown) draw(f);
  requestAnimationFrame(loop);
}

function buildTicks() {
  const box = $('#ticks'); box.textContent = '';
  const add = (cls, name, frame) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'tick ' + cls; b.tabIndex = -1;
    b.title = name; b.setAttribute('aria-label', `${name}(으)로 이동`); b.style.left = (frame / last * 100) + '%';
    b.addEventListener('click', () => seekTo(frame)); box.appendChild(b);
  };
  JN.chapters.forEach((c) => add('chap', c.name, c.frame));
  const same = JN.chapters.length === JN.places.length && JN.chapters.every((c, i) => c.name === JN.places[i].name);
  if (!same) JN.places.forEach((p) => add('place', p.name, p.frame));
}

function showFail() {
  document.body.classList.add('failed'); $('#fail').hidden = false;
  let url = null; try { url = new URL(J.videoUrl); } catch { /* no video link */ }
  if (url && /^https?:$/.test(url.protocol)) { $('#failLink').href = url.href; $('#failLink').hidden = false; }
}

// Phones may not load any audio until the first tap, so the player never waits for it: the element is kept
// whenever a file is named, and only a real error (missing or broken file) removes the sound.
function loadAudio(src) {
  const a = new Audio(); a.preload = 'auto';
  a.addEventListener('error', () => { if (audio === a) audio = null; $('#btnSound').hidden = true; });
  a.src = src; a.hidden = true; document.body.appendChild(a);
  return a;
}

async function start() {
  const nearBar = (y) => document.body.classList.toggle('barshow', y >= innerHeight - Math.max($('#bar').offsetHeight, 80) - 12);
  addEventListener('mousemove', (e) => nearBar(e.clientY));
  document.documentElement.addEventListener('mouseleave', () => document.body.classList.remove('barshow'));
  fit(); addEventListener('resize', () => { fit(); if (JN) window.setMode(document.body.classList.contains('integrated') ? 'integrated' : 'split'); });
  await new Promise((res) => { const t = setInterval(() => { if (window.ready || window.initError) { clearInterval(t); res(); } }, 50); });
  if (window.initError) return showFail();
  JN = window.JOURNEY; fps = JN.fps; last = JN.totalFrames - 1; seek.max = last;
  const [cfg, sources] = await Promise.all([getJSON(UP + 'data/player.json'), getJSON(UP + 'data/sources.json')]);
  lines = Array.isArray(cfg?.lines) ? cfg.lines.filter((l) => l && typeof l.t === 'number' && typeof l.dur === 'number' && typeof l.text === 'string') : [];
  cards = resolveCards(sources, JN.places);
  cardSpan = window.frameInfo(last).km * 0.04;   // about eight seconds of walking past the place
  if (typeof cfg?.audio === 'string' && cfg.audio) { audio = loadAudio(UP + cfg.audio); $('#btnSound').hidden = false; }
  $('#btnSubs').hidden = !lines.length; document.body.classList.toggle('nosubs', !lines.length);
  $('#btnFull').hidden = !document.fullscreenEnabled;
  buildTicks();
  if (innerWidth < 700) window.setMode('integrated');
  const modeLabel = () => { $('#btnMode').textContent = document.body.classList.contains('integrated') ? '통합' : '분할'; };
  modeLabel(); fit(); draw(0);

  $('#bigPlay').disabled = false;
  $('#bigPlay').addEventListener('click', play);
  $('#btnPlay').addEventListener('click', () => (playing ? pause() : play()));
  wrap.addEventListener('click', (e) => { if (e.target.closest('#bigPlay, #fail, a')) return; playing ? pause() : play(); });
  $('#btnFirst').addEventListener('click', () => seekTo(0));
  $('#btnPrev').addEventListener('click', () => seekTo(prevTarget(JN.chapters, shown, fps)));
  $('#btnNext').addEventListener('click', () => seekTo(nextTarget(JN.chapters, shown)));
  seek.addEventListener('input', () => { dragging = true; seekTo(seek.value); });
  seek.addEventListener('change', () => { dragging = false; });
  $('#btnSpeed').addEventListener('click', () => {
    now(); rate = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    if (audio) audio.playbackRate = rate;
    $('#btnSpeed').textContent = rate + '×';
  });
  $('#btnSound').addEventListener('click', () => {
    if (!audio) return; audio.muted = !audio.muted;
    $('#btnSound path').setAttribute('d', audio.muted ? MUTED : SOUND);
    $('#btnSound').setAttribute('aria-label', audio.muted ? '소리 켜기' : '소리 끄기');
  });
  $('#btnSubs').addEventListener('click', () => { subsOn = !subsOn; $('#btnSubs').setAttribute('aria-pressed', String(subsOn)); draw(shown); });
  $('#btnMode').addEventListener('click', () => {
    window.setMode(document.body.classList.contains('integrated') ? 'split' : 'integrated'); modeLabel(); draw(shown);
  });
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  $('#btnFull').addEventListener('click', full);
  // keyboard: Space play/pause, arrows previous/next, F full screen. Typing fields and the seek slider keep their own keys.
  const typing = (e) => e.target.closest('input:not([type=range]), textarea, select, [contenteditable]');
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) playing ? pause() : play(); }
    else if (e.target === seek) return;
    else if (e.code === 'ArrowLeft') { e.preventDefault(); seekTo(prevTarget(JN.chapters, shown, fps)); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); seekTo(nextTarget(JN.chapters, shown)); }
    else if (e.code === 'KeyF' && document.fullscreenEnabled) full();
  });
  addEventListener('keyup', (e) => { if (e.code === 'Space' && !typing(e)) e.preventDefault(); });   // Space must not also press the focused button

  window.player = { play, pause, seek: seekTo, get frame() { return shown; }, get playing() { return playing; }, get rate() { return rate; } };
  requestAnimationFrame(loop);
}
start();
