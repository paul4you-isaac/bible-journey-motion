import * as THREE from 'three';
import { Line2 } from '../node_modules/three/examples/jsm/lines/Line2.js';
import { LineGeometry } from '../node_modules/three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from '../node_modules/three/examples/jsm/lines/LineMaterial.js';
import { J } from './journey.js';

const QS = new URLSearchParams(location.search);
let MODE = QS.get('mode') || 'split';
if (MODE === 'integrated') document.body.classList.add('integrated');
const UP = '../';                      // project root as seen from this page (build_player.mjs rewrites this line)

const FPS = 30;
const EX = J.ex;                       // vertical exaggeration
// J.nights = null: one continuous walk with short pauses at the named stops (long journeys).
// J.nights = { ends: [km, ...] }: walk by day, darken and stop for each night (journeys of a few days).
const NIGHTS = J.nights || null;
const DUSK = NIGHTS?.dusk ?? 1.2, NIGHT = NIGHTS?.night ?? 2.6, DAWN = NIGHTS?.dawn ?? 1.2;
const FLAT = J.flatGrade ?? 0.02;     // |grade| below this reads as flat ground
const T = { introEnd: 4.5, flyEnd: 8, total: J.seconds || 180 };
// arrival comes DUSK seconds before journeyEnd in both modes (a short settle before the camera pulls out)
T.endIn = T.total - 5.6; T.pullEnd = T.endIn - 0.4; T.journeyEnd = T.pullEnd - 6; T.arrive = T.journeyEnd - DUSK;
// A reading scene (journey.js `reading`) is put in after the opening: the journey stands still for its length, then goes on.
// Inside this file the journey keeps its own frame numbers (f, 0..JF-1); the outside world counts the reading in (F, 0..TOTAL_FRAMES-1).
// `reading` may be a list: the scenes follow one another. `stopReadings` are the same kind of scene at a named stop (added in init, once the timeline is known).
const asScenes = (x) => (Array.isArray(x) ? x : x ? [x] : []).filter((r) => r && Array.isArray(r.verses) && r.verses.length && r.seconds > 0);
const JF = Math.round(T.total * FPS), RA = Math.round(T.introEnd * FPS);
// pauses: the journey stands at its frame `at` for n frames while the scene `rd` plays; `start` is the outside frame it begins at
const PZ = asScenes(J.reading).map((rd, i) => ({ at: RA, n: Math.round(rd.seconds * FPS), rd, lead: i ? 1 : 1.2 }));
let PF = 0;
const layPauses = () => { PZ.sort((a, b) => a.at - b.at); PF = 0; for (const p of PZ) { p.start = p.at + PF; PF += p.n; } };
layPauses();
// An end reading (journey.js `endReading`) holds the end card for its length after the journey: the last journey frame stays.
const ER = J.endReading && Array.isArray(J.endReading.verses) && J.endReading.verses.length && J.endReading.seconds > 0 ? J.endReading : null;
const EF = ER ? Math.round(ER.seconds * FPS) : 0, ERO = [];
export let TOTAL_FRAMES = JF + PF + EF;
const innerF = (F) => { let off = 0; for (const p of PZ) { if (F < p.start) break; if (F < p.start + p.n) return p.at; off += p.n; } return Math.min(F - off, JF - 1); };
const outerF = (f) => { let off = 0; for (const p of PZ) if (f > p.at) off += p.n; return f + off; };
const inPause = (F) => PZ.some((p) => F >= p.start && F < p.start + p.n);
const CAPTIONS = J.captions;
const GEO = J.geo;

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => t * t * (3 - 2 * t);
const easeIO = (t) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t, 0, 1));
const lerp = (a, b, t) => a + (b - a) * t;

async function loadJSON(u) { return (await fetch(u)).json(); }
// 'light' = smaller satellite picture, coarser terrain and fewer pixels, for phones. Capture always uses 'high'.
function pickQuality() {
  const q = QS.get('quality'); if (q === 'light' || q === 'high') return q;
  if (!window.PLAYER) return 'high';
  if (Math.min(screen.width, screen.height) < 700) return 'light';
  const gl = document.createElement('canvas').getContext('webgl2');
  return gl && gl.getParameter(gl.MAX_TEXTURE_SIZE) < 4096 ? 'light' : 'high';
}
function loadImage(u) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; }); }

let R, M, Hgt, DW, DH, HC, mPerPx, SRC = null, lineRes;
let amb, sunL, moonL, P = {}, phase = [];
let renderer, scene, camera, terrain, lineDone, lineGlow, lineAll, curtain, curtainEdge, marker, halo;
let routeW = [], cumKm = [], cam = [], kmAt = [];
const labels = {};

function heightPx(x, y) {      // bilinear terrain height (metres) at DEM pixel coords
  x = clamp(x, 0, DW - 1.001); y = clamp(y, 0, DH - 1.001);
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * DW + x0;
  return Hgt[i] * (1 - fx) * (1 - fy) + Hgt[i + 1] * fx * (1 - fy) + Hgt[i + DW] * (1 - fx) * fy + Hgt[i + DW + 1] * fx * fy;
}
const yOf = (m) => (m / mPerPx) * EX;
const toWorld = (x, y, lift = 0) => new THREE.Vector3(x - DW / 2, yOf(heightPx(x, y)) + lift, y - HC / 2);
function lonlatPx(lat, lon) {
  const z = M.dem.z, r = lat * Math.PI / 180;
  const x = (lon + 180) / 360 * 2 ** z, y = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z;
  return [(x - M.dem.x0) * 256, (y - M.dem.y0) * 256];
}

function fillText() {           // page text comes from journey.js
  document.title = `${J.title} — 고도와 지도`;
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = J[el.dataset.t] ?? ''; });
  if (J.verseSize) document.documentElement.style.setProperty('--verse-size', J.verseSize + 'px');
  if (Array.isArray(J.titleCard) && J.titleCard.length && !$('#titlecard')) {   // opening title scene: [title, line, reference]
    const c = document.createElement('div'); c.id = 'titlecard';
    J.titleCard.slice(0, 3).forEach((x, i) => { const e = document.createElement(['b', 'p', 'span'][i]); e.textContent = String(x); c.append(e); });
    $('#endcard').after(c);
  }
  const v = $('#endcard p'); v.textContent = '';
  let verse = J.verse || [];
  const end = (Array.isArray(SRC?.passages) ? SRC.passages : []).find((x) => x && x.endCard && typeof x.text === 'string' && x.text.trim());
  if (end) {                     // a passage marked as the end card replaces journey.js verse
    verse = end.text.trim().split('\n').map((x) => x.trim()).filter(Boolean);
    $('#endcard span').textContent = typeof end.ref === 'string' ? end.ref : '';
    const longest = Math.max(...verse.map((x) => x.length));
    document.documentElement.style.setProperty('--verse-size', Math.max(22, Math.min(40, Math.floor(1500 / longest))) + 'px');
  }
  if (ER) {                      // end reading: one block a verse, lit as it is read (t: seconds from when the end card starts to appear)
    v.classList.add('read'); ERO.length = 0; $('#endcard span').textContent = typeof ER.ref === 'string' ? ER.ref : (J.verseRef ?? '');
    ER.verses.forEach((x, i, a) => { const e = document.createElement('i'), n = document.createElement('sup'); n.textContent = String(x.n); e.append(n, ' ' + x.text); v.append(e); ERO.push([e, x.t, i + 1 < a.length ? a[i + 1].t : 1e9]); });
    return;
  }
  verse.forEach((line, i, a) => {
    v.append((i === 0 ? '“' : '') + line + (i === a.length - 1 ? '”' : ''));
    if (i < a.length - 1) v.append(document.createElement('br'));
  });
}

async function init() {
  SRC = await loadJSON(UP + 'data/sources.json').catch(() => null);   // optional; a missing or broken file means no sources
  if (!SRC || typeof SRC !== 'object' || Array.isArray(SRC)) SRC = null;
  fillText();
  const light = pickQuality() === 'light';
  [R, M] = await Promise.all([loadJSON(UP + 'data/route.json'), loadJSON(UP + 'data/mosaic.json')]);
  const [demImg, satImg] = await Promise.all([loadImage(UP + 'data/dem.png'),
    light ? loadImage(UP + 'data/sat_light.jpg').catch(() => loadImage(UP + 'data/sat.jpg')) : loadImage(UP + 'data/sat.jpg')]);
  DW = demImg.width; DH = demImg.height; mPerPx = R.mPerPx;
  const satH = M.sat?.h ?? satImg.height, satScale = satImg.height / satH;   // sat_light.jpg is sat.jpg scaled down
  HC = Math.floor(satH / 2);                    // satellite mosaic is 2x DEM resolution; crop terrain to it
  const c = document.createElement('canvas'); c.width = DW; c.height = DH;
  const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(demImg, 0, 0);
  const px = cx.getImageData(0, 0, DW, DH).data;
  Hgt = new Float32Array(DW * DH);
  for (let i = 0; i < DW * DH; i++) Hgt[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;

  const glc = $('#gl');
  const W = glc.clientWidth, H = glc.clientHeight;
  renderer = new THREE.WebGLRenderer({ canvas: glc, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(light ? 0.6 : 1); renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xd6dde0, 1400, 4200);
  camera = new THREE.PerspectiveCamera(36, W / H, 2, 9000);

  // terrain mesh
  const step = light ? 4 : 2, nx = Math.floor((DW - 1) / step) + 1, nz = Math.floor((HC - 1) / step) + 1;
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, x = i * step, y = j * step;
    pos[k * 3] = x - DW / 2; pos[k * 3 + 1] = yOf(Hgt[y * DW + x]); pos[k * 3 + 2] = y - HC / 2;
    uv[k * 2] = (x + 0.5) / DW; uv[k * 2 + 1] = 1 - (y + 0.5) / HC;
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6); let n = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1;
    idx[n++] = a; idx[n++] = d; idx[n++] = b; idx[n++] = b; idx[n++] = d; idx[n++] = e;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
  const sc = document.createElement('canvas'); sc.width = satImg.width; sc.height = Math.round(HC * 2 * satScale);
  const sx = sc.getContext('2d'); sx.drawImage(satImg, 0, 0);
  const haze = (x0, y0, x1, y1, w, h) => { const gr = sx.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, 'rgba(206,214,218,.85)'); gr.addColorStop(1, 'rgba(206,214,218,0)'); sx.fillStyle = gr; return gr; };
  const E = Math.round(150 * satScale), SW = sc.width, SH = sc.height;
  haze(0, 0, E, 0); sx.fillRect(0, 0, E, SH); haze(SW, 0, SW - E, 0); sx.fillRect(SW - E, 0, E, SH);
  haze(0, 0, 0, E); sx.fillRect(0, 0, SW, E); haze(0, SH, 0, SH - E); sx.fillRect(0, SH - E, SW, E);
  const tex = new THREE.CanvasTexture(sc); tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.needsUpdate = true;
  terrain = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex }));
  scene.add(terrain);
  amb = new THREE.AmbientLight(0xffffff, 2.3); scene.add(amb);
  sunL = new THREE.DirectionalLight(0xfff2e0, 2.2); sunL.position.set(-600, 900, -500); scene.add(sunL);
  moonL = new THREE.DirectionalLight(0x9fb4ff, 0); moonL.position.set(400, 900, -500); scene.add(moonL);
  buildStars();

  // route in world space
  for (let i = 0; i < R.pts.length; i += 2) {
    const [x, y] = R.pts[i]; routeW.push(toWorld(x, y, 0.8)); cumKm.push(R.km[i]);
  }
  const last = R.pts.length - 1;
  if ((last % 2) !== 0) { routeW.push(toWorld(...R.pts[last], 0.8)); cumKm.push(R.km[last]); }
  const flat = routeW.flatMap((v) => [v.x, v.y, v.z]);
  const res = lineRes = new THREE.Vector2(W, H);
  const mkLine = (width, color, opacity, dashed) => {
    const lg = new LineGeometry(); lg.setPositions(flat);
    const lm = new LineMaterial({ color, linewidth: width, transparent: true, opacity, resolution: res, dashed,
      dashSize: 5, gapSize: 4, depthTest: true });
    const l = new Line2(lg, lm); if (dashed) l.computeLineDistances(); l.renderOrder = 3; scene.add(l); return l;
  };
  lineAll = mkLine(3, 0xfffaf0, 0.75, true);
  lineGlow = mkLine(16, 0xff7a3d, 0.28, false);
  lineDone = mkLine(6, 0xd8402a, 1, false);

  // sea-level curtain: from route up to 0 m where the path runs below sea level
  const cp = [], ci = [];
  routeW.forEach((v, i) => {
    const below = v.y < 0;
    cp.push(v.x, below ? v.y : 0, v.z, v.x, 0, v.z);
    if (i > 0) { const a = (i - 1) * 2; ci.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); cg.setIndex(ci);
  curtain = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ color: 0x4aa8ff, transparent: true, opacity: 0.33,
    side: THREE.DoubleSide, depthWrite: false, fog: false }));
  curtain.renderOrder = 2; scene.add(curtain);
  const eg = new LineGeometry(); eg.setPositions(routeW.flatMap((v) => [v.x, 0, v.z]));
  curtainEdge = new Line2(eg, new LineMaterial({ color: 0xbfe4ff, linewidth: 2, transparent: true, opacity: 0.9, resolution: res }));
  curtainEdge.renderOrder = 3; scene.add(curtainEdge);

  // marker + halo
  marker = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const rim = new THREE.Mesh(new THREE.SphereGeometry(1.45, 24, 16), new THREE.MeshBasicMaterial({ color: 0xb8321f }));
  rim.renderOrder = 4; marker.add(rim); marker.renderOrder = 5; scene.add(marker);
  const hc = document.createElement('canvas'); hc.width = hc.height = 128;
  const hx = hc.getContext('2d'), grd = hx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,170,110,0.9)'); grd.addColorStop(0.35, 'rgba(255,110,60,0.45)'); grd.addColorStop(1, 'rgba(255,90,40,0)');
  hx.fillStyle = grd; hx.fillRect(0, 0, 128, 128);
  halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(hc), depthTest: false, transparent: true, blending: THREE.AdditiveBlending }));
  halo.renderOrder = 6; scene.add(halo);

  buildLabels(); buildStopList(); planTimeline();
  for (const sr of asScenes(J.stopReadings)) {      // a reading at a named stop: the journey waits there, just after it arrives
    const st = R.stops.find((x) => x.name === sr.stop), fa = st && st.km > 0 ? phase.findIndex((p) => p.km >= st.km - 0.05) : -1;
    if (fa >= 0) PZ.push({ at: Math.min(fa + 18, JF - 1), n: Math.round(sr.seconds * FPS), rd: sr, lead: 0 });
  }
  layPauses(); TOTAL_FRAMES = JF + PF + EF;
  PZ.forEach(buildReading); buildBands();
  window.TOTAL_FRAMES = TOTAL_FRAMES; window.FLY_END = T.flyEnd + PZ.filter((p) => p.at === RA).reduce((a, p) => a + p.n, 0) / FPS;
  window.renderFrame = renderFrame;
  const firstFrame = (test) => { const f = phase.findIndex(test); return outerF(f < 0 ? JF - 1 : f); };
  const places = R.stops.map((s) => ({ name: s.name, km: s.km, frame: s.km <= 0 ? 0 : firstFrame((p) => p.km >= s.km - 0.05), icon: iconOf(s.name) }));
  CHAPTERS = NIGHTS
    ? NIGHTS.ends.map((_, d) => ({ name: NIGHTS.ordinals?.[d] ? `${NIGHTS.ordinals[d]} 날` : `${d + 1}일째`, frame: d === 0 ? 0 : firstFrame((p) => p.walk && p.d === d) }))
    : places.map((p) => ({ name: p.name, frame: p.frame }));
  window.JOURNEY = { fps: FPS, totalFrames: TOTAL_FRAMES, title: J.title, chapters: CHAPTERS, places, videoUrl: J.videoUrl || null };
  window.frameInfo = frameInfo; window.setMode = setMode;
  const all = (fn) => Array.from({ length: TOTAL_FRAMES }, (_, F) => fn(innerF(F), F));
  window.DBG = () => ({ km: all((f) => kmAt[f]), a: all((f) => cam[f].a || 0), n: all((f) => phase[f].n), d: all((f) => phase[f].d), w: all((f) => !!phase[f].walk), r: all((f, F) => inPause(F)), e: all((f, F) => F >= JF + PF) });
  renderFrame(0);
  window.ready = true;
}

// ---------------- reading scene ----------------
// journey.js: reading: { ref, seconds, verses: [{ n, t, text }], tree: { nodes: [{ id, name, x, y, at, main, note, noteAt, dimAt }], links: [{ a, b, kind, at }] } }
// t is seconds from the start of the scene. `at` is [verse number, 0..1]: how far into the reading of that verse the thing appears.
// Each pause (PZ) gets its own box; p.items is [element, appear second, kind, step-back second].
function buildReading(p, idx) {
  const RD = p.rd, RDO = p.items = [];
  const E = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const S = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const V = RD.verses, vt = (n) => { const i = V.findIndex((v) => v.n === n); if (i < 0) return 0; return [V[i].t, (i + 1 < V.length ? V[i + 1].t : RD.seconds - 1) - V[i].t]; };
  const when = (at) => { if (!Array.isArray(at)) return 0; const [t0, d] = vt(at[0]); return t0 + d * (at[1] || 0); };
  const box = E('div', 'reading'); if (idx === 0) box.id = 'reading'; p.box = box;
  const left = E('div', 'rv'); left.append(E('h2', null, RD.ref || ''));
  V.forEach((v, i) => { const p = E('p'); p.append(E('sup', null, String(v.n)), ' ' + v.text); left.append(p); RDO.push([p, v.t, 'verse', i + 1 < V.length ? V[i + 1].t : 1e9]); });
  box.append(left);
  const tr = RD.tree;
  if (tr && Array.isArray(tr.nodes)) {
    const W = 1000, H = 800, NW = 172, NH = 68, svg = S('svg', { viewBox: `0 0 ${W} ${H}`, class: 'tree' });
    const pos = Object.fromEntries(tr.nodes.map((n) => [n.id, { x: n.x * W, y: n.y * H }]));
    for (const l of tr.links || []) {
      const a = pos[l.a], b = pos[l.b]; if (!a || !b) continue; let d;
      if (l.kind === 'spouse') d = Math.abs(a.y - b.y) < 1 ? `M${a.x + Math.sign(b.x - a.x) * NW / 2},${a.y} H${b.x - Math.sign(b.x - a.x) * NW / 2}`
        : `M${a.x},${a.y + NH / 2} Q${a.x},${b.y} ${b.x - Math.sign(b.x - a.x) * NW / 2},${b.y}`;
      else { const m = (a.y + b.y) / 2; d = `M${a.x},${a.y + NH / 2} V${m} H${b.x} V${b.y - NH / 2}`; }
      const e = S('path', { d, class: l.kind === 'spouse' ? 'spouse' : 'child' }); svg.append(e); RDO.push([e, when(l.at), 'link']);
    }
    for (const n of tr.nodes) {
      const { x, y } = pos[n.id], g = S('g', { class: 'node' + (n.main ? ' main' : '') });
      g.append(S('rect', { x: x - NW / 2, y: y - NH / 2, width: NW, height: NH, rx: NH / 2 }));
      const t = S('text', { x, y: y + 13, 'text-anchor': 'middle' }); t.textContent = n.name; g.append(t); svg.append(g);
      RDO.push([g, when(n.at), 'node', n.dimAt ? when(n.dimAt) : 1e9]);
      if (n.note) { const nt = n.notePos === 'above-right' ? S('text', { x: x + 16, y: y - NH / 2 - 14, 'text-anchor': 'start', class: 'note' }) : S('text', { x, y: y + NH / 2 + 34, 'text-anchor': 'middle', class: 'note' }); nt.textContent = n.note; svg.append(nt); RDO.push([nt, when(n.noteAt || n.at), 'note']); }
    }
    box.append(svg);
  } else box.classList.add('solo');
  $('#endcard').after(box);
}
function drawReading(F) {
  const tO = F / FPS;
  for (const p of PZ) {
    if (!p.box) continue;
    const s = tO - p.start / FPS, end = p.rd.seconds;
    // an opening scene comes up under the fading title (or the scene before it); a scene at a stop comes up in its own first second. Each leaves in its last second.
    const o = smooth(p.lead ? clamp((s + p.lead) / p.lead, 0, 1) : clamp(s, 0, 1)) * (1 - smooth(clamp(s - (end - 1), 0, 1)));
    if (o === 0 && p.shown === 0) continue;
    p.box.style.opacity = p.shown = o;
    for (const [e, t0, kind, t1] of p.items) {
      let v = smooth(clamp((s - t0) / 0.6, 0, 1));
      if (kind === 'verse') v *= 1 - 0.5 * smooth(clamp((s - t1) / 0.6, 0, 1));          // a verse already read steps back
      if (kind === 'node') v *= 1 - 0.55 * smooth(clamp((s - t1) / 0.8, 0, 1));
      e.style.opacity = v;
    }
  }
  for (const b of BANDS) { const s = tO - b.start / FPS; b.el.style.opacity = smooth(clamp(s / 0.8, 0, 1)) * (1 - smooth(clamp((s - (b.seconds - 0.8)) / 0.8, 0, 1))); }
}
// journey.js: bands: [{ stop, seconds, n, text, ref }]: a verse shown under the map from the moment the walkers leave that stop, while it is read
let BANDS = [];
function buildBands() {
  BANDS = [];
  for (const b of Array.isArray(J.bands) ? J.bands : []) {
    const st = b && R.stops.find((x) => x.name === b.stop); if (!st || !(b.seconds > 0) || typeof b.text !== 'string') continue;
    const f1 = phase.findIndex((p) => p.walk && p.km > st.km + 0.01); if (f1 < 0) continue;
    const el = document.createElement('div'), q = document.createElement('p'); el.className = 'band';
    if (b.n != null) { const n = document.createElement('sup'); n.textContent = String(b.n); q.append(n, ' '); }
    q.append(b.text); el.append(q);
    if (typeof b.ref === 'string') { const r = document.createElement('span'); r.textContent = b.ref; el.append(r); }
    $('#credit').before(el); BANDS.push({ el, start: outerF(f1), seconds: b.seconds });
  }
}

// ---------------- player API ----------------
let CHAPTERS = [];
const iconOf = (name) => { const v = SRC?.icons && !Array.isArray(SRC.icons) ? SRC.icons[name] : null; return typeof v === 'string' && v ? v : null; };
const captionIdx = (km) => { let ci = 0; for (let i = 0; i < CAPTIONS.length; i++) if (km >= CAPTIONS[i][0]) ci = i; return ci; };
function frameInfo(f) {
  const F = clamp(Math.round(f), 0, TOTAL_FRAMES - 1);
  const km = kmAt[innerF(F)]; let chapter = 0;
  for (let i = 0; i < CHAPTERS.length; i++) if (CHAPTERS[i].frame <= F) chapter = i;
  return { km, elev: Math.round(elevAtKm(km)), chapter, caption: CAPTIONS[captionIdx(km)][1] };
}
function setMode(mode) {          // 'split' or 'integrated', without reloading
  MODE = mode === 'integrated' ? 'integrated' : 'split';
  document.body.classList.toggle('integrated', MODE === 'integrated');
  const glc = renderer.domElement, W = glc.clientWidth, H = glc.clientHeight;
  renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
  lineRes.set(W, H);
  for (const l of [lineAll, lineGlow, lineDone, curtainEdge]) l.material.resolution = lineRes;
  renderFrame(window.lastFrame || 0);
}

// ---------------- timeline ----------------
function planTimeline() {
  // per-frame: km, day index, nightness n (0 day .. 1 night), sun arc sArc (0 sunrise .. 1 sunset), time-of-day label
  // effort per km grows on steep ground: Tobler speed, exaggerated so the change reads on screen
  const STEP = 0.1, EK = [], EE = []; let acc = 0;
  for (let k = 0; k <= J.total + 1e-9; k += STEP) {
    const kk = Math.min(k, J.total); EK.push(kk); EE.push(acc);
    acc += STEP * Math.pow(5.04 / toblerKmh(gradeAtKm(kk + STEP / 2) * J.paceGain), 1.8);
  }
  const effortAt = (k) => { const i = clamp(k / STEP, 0, EK.length - 1), a = Math.floor(i); return lerp(EE[a], EE[Math.min(a + 1, EE.length - 1)], i - a); };
  const kmAtEffort = (e) => { let lo = 0, hi = EE.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (EE[m] <= e) lo = m; else hi = m; }
    return lerp(EK[lo], EK[hi], EE[hi] === EE[lo] ? 0 : (e - EE[lo]) / (EE[hi] - EE[lo])); };
  const effTotal = effortAt(J.total);
  const blocks = []; let t = T.flyEnd;
  if (NIGHTS) {                     // day walks end at NIGHTS.ends[d]; dusk, night, dawn in between
    const ends = NIGHTS.ends, walkTotal = T.arrive - T.flyEnd - (ends.length - 1) * (DUSK + NIGHT + DAWN);
    let k0 = 0;
    ends.forEach((k1, d) => {
      const e0 = effortAt(k0), e1 = effortAt(k1), dur = (e1 - e0) / effTotal * walkTotal;
      blocks.push({ kind: 'walk', t0: t, t1: t + dur, e0, e1, d }); t += dur;
      blocks.push({ kind: 'dusk', t0: t, t1: t + DUSK, k: k1, d }); t += DUSK;
      if (d === ends.length - 1) { blocks.push({ kind: 'night', t0: t, t1: 1e9, k: k1, d }); return; }
      blocks.push({ kind: 'night', t0: t, t1: t + NIGHT, k: k1, d }); t += NIGHT;
      blocks.push({ kind: 'dawn', t0: t, t1: t + DAWN, k: k1, d: d + 1 }); t += DAWN;
      k0 = k1;
    });
  } else {                          // one walk, short holds at the named stops
    const K = R.stops.map((x) => x.km);
    const HOLD = R.stops.map((x) => (J.stopHolds && J.stopHolds[x.name] > 0 ? J.stopHolds[x.name] : J.stopHold));   // stopHolds: { name: seconds } for a longer stay at one stop
    const walkTotal = T.arrive - T.flyEnd - HOLD.slice(1, -1).reduce((a, b) => a + b, 0);
    for (let i = 0; i < K.length - 1; i++) {
      const e0 = effortAt(K[i]), e1 = effortAt(K[i + 1]), dur = (e1 - e0) / effTotal * walkTotal;
      blocks.push({ kind: 'walk', t0: t, t1: t + dur, e0, e1 }); t += dur;
      if (i < K.length - 2) { blocks.push({ kind: 'hold', t0: t, t1: t + HOLD[i + 1], k: K[i + 1] }); t += HOLD[i + 1]; }
    }
    blocks.push({ kind: 'hold', t0: t, t1: 1e9, k: K[K.length - 1] });
  }
  for (let f = 0; f < JF; f++) {
    const tt = f / FPS;
    let ph;
    if (tt < T.flyEnd) {
      if (NIGHTS) {                 // pre-dawn over the overview, sunrise during the fly-in
        const u = smooth(clamp((tt - 0.8) / 6.4, 0, 1));
        ph = { km: 0, d: 0, n: 0.85 * (1 - u), sArc: 0.1 * u, tod: u < 0.6 ? '새벽' : '아침' };
      } else ph = { km: 0 };
    } else {
      const bl = blocks.find((x) => tt >= x.t0 && tt < x.t1) || blocks[blocks.length - 1];
      const u = clamp((tt - bl.t0) / (bl.t1 - bl.t0), 0, 1);
      if (bl.kind === 'walk') {
        const fu = u - 0.7 * Math.sin(2 * Math.PI * u) / (2 * Math.PI);   // start and stop gently
        ph = { km: kmAtEffort(lerp(bl.e0, bl.e1, fu)), walk: true };
        if (NIGHTS) { const sArc = 0.1 + 0.8 * u;
          Object.assign(ph, { d: bl.d, n: 0, sArc, tod: sArc < 0.35 ? '아침' : sArc < 0.68 ? '한낮' : '오후' }); }
      } else if (bl.kind === 'hold') ph = { km: bl.k };
      else if (bl.kind === 'dusk') ph = { km: bl.k, d: bl.d, n: smooth(u), sArc: 0.9 + 0.1 * u, tod: '해 질 녘' };
      else if (bl.kind === 'night') ph = { km: bl.k, d: bl.d, n: 1, sArc: 1, tod: '밤', night: true };
      else ph = { km: bl.k, d: bl.d, n: 1 - smooth(u), sArc: 0.1 * u, tod: '새벽' };
    }
    if (!NIGHTS) Object.assign(ph, { n: 0, sArc: 0.42, d: Math.min(J.days - 1, Math.floor(ph.km / J.total * J.days)) });
    phase.push(ph); kmAt.push(ph.km);
  }

  // follow camera: target on route, heading along smoothed travel direction
  const raw = kmAt.map((k) => {
    const p = posAtKm(k), a = posAtKm(Math.max(0, k - J.headWin)), b = posAtKm(Math.min(J.total, k + J.headWin));
    return { p, h: Math.atan2(b.x - a.x, b.z - a.z) };
  });
  let prev = raw[0].h;                               // unwrap
  raw.forEach((r) => { while (r.h - prev > Math.PI) r.h -= 2 * Math.PI; while (r.h - prev < -Math.PI) r.h += 2 * Math.PI; prev = r.h; });
  const gauss = (arr, sig, get) => arr.map((_, i) => {
    let s = 0, w = 0; for (let j = -3 * sig; j <= 3 * sig; j++) { const q = arr[clamp(i + j, 0, arr.length - 1)]; const ww = Math.exp(-(j * j) / (2 * sig * sig)); s += get(q) * ww; w += ww; } return s / w;
  });
  const hs = gauss(raw, 80, (r) => r.h);
  const tx = gauss(raw, 12, (r) => r.p.x), ty = gauss(raw, 12, (r) => r.p.y), tz = gauss(raw, 12, (r) => r.p.z);
  // climbing to high ground: steep rise ahead x how high it leads -> low, side-on camera
  const climbRaw = kmAt.map((k) => {
    const k2 = Math.min(J.total, k + J.climbLook), rise = (elevAtKm(k2) - elevAtKm(k)) / Math.max(1, (k2 - k) * 1000);
    return { a: clamp(rise / J.climbGrade, 0, 1) * clamp((elevAtKm(k2) + J.climbAlt[0]) / J.climbAlt[1], 0.25, 1) };
  });
  const climb = gauss(climbRaw, 45, (r) => r.a);
  const box = new THREE.Box3().setFromPoints(routeW), ctr = box.getCenter(new THREE.Vector3());
  const NU = !!J.northUp;                            // journey.js: northUp: true keeps north at the top of the map the whole way (the camera does not turn with the road)
  const over = NU ? { t: new THREE.Vector3(ctr.x, 0, ctr.z - 120), h: Math.PI, pitch: 0.92, dist: 2350 } : { t: new THREE.Vector3(ctr.x + 40, 0, ctr.z + 120), h: 0.18, pitch: 0.92, dist: 2350 };
  for (let f = 0; f < JF; f++) {
    const tt = f / FPS;
    const a = smooth(clamp(climb[f] * 1.25, 0, 1));
    const follow = { t: new THREE.Vector3(tx[f], ty[f] * 0.6 + 6 * a, tz[f]), h: NU ? Math.PI : hs[f] + 0.85 * a, pitch: 0.70 - 0.40 * a, dist: J.followDist - (J.followPull ?? 0.2 * J.followDist) * a, a };
    let c;
    if (tt < T.introEnd) c = { ...over, dist: over.dist + (T.introEnd - tt) * 40 };
    else if (tt < T.flyEnd) c = mixCam(over, follow, smooth((tt - T.introEnd) / (T.flyEnd - T.introEnd)));
    else if (tt < T.journeyEnd + 0.6) c = follow;
    else c = mixCam(follow, { ...over, dist: over.dist + 150 }, smooth((tt - T.journeyEnd - 0.6) / (T.pullEnd - T.journeyEnd - 0.6)));
    cam.push(c);
  }
}
function mixCam(a, b, s) {
  const e = s;  // distance on a log scale reads as a smooth zoom
  return { a: lerp(a.a || 0, b.a || 0, e), t: a.t.clone().lerp(b.t, e), h: lerp(a.h, b.h + Math.round((a.h - b.h) / (2 * Math.PI)) * 2 * Math.PI, e),
    pitch: lerp(a.pitch, b.pitch, e), dist: Math.exp(lerp(Math.log(a.dist), Math.log(b.dist), e)) };
}
function idxAtKm(k) {
  let lo = 0, hi = cumKm.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cumKm[m] <= k) lo = m; else hi = m; }
  const f = cumKm[hi] === cumKm[lo] ? 0 : (k - cumKm[lo]) / (cumKm[hi] - cumKm[lo]);
  return lo + clamp(f, 0, 1);
}
function gradeAtKm(k, w = J.gradeWin) { const a = clamp(k - w, 0, J.total), b = clamp(k + w, 0, J.total); return (elevAtKm(b) - elevAtKm(a)) / Math.max(1, (b - a) * 1000); }
function toblerKmh(g) { return 6 * Math.exp(-3.5 * Math.abs(g + 0.05)); }
function posAtKm(k) { const i = idxAtKm(k), a = Math.floor(i); return routeW[a].clone().lerp(routeW[Math.min(a + 1, routeW.length - 1)], i - a); }
function elevAtKm(k) {
  let lo = 0, hi = R.km.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (R.km[m] <= k) lo = m; else hi = m; }
  const f = R.km[hi] === R.km[lo] ? 0 : (k - R.km[lo]) / (R.km[hi] - R.km[lo]);
  return lerp(R.el[lo], R.el[hi], clamp(f, 0, 1));
}

// ---------------- overlays ----------------
function buildLabels() {
  const L = $('#labels');
  R.stops.forEach((s, i) => {
    const el = document.createElement('div'); el.className = 'lab stop';
    el.innerHTML = `<div class="chip">${badge(s.name, i)}${esc(s.name)}</div><div class="stem"></div>`;
    L.appendChild(el); const [x, y] = R.pts[s.idx];
    labels['s' + i] = { el, w: toWorld(x, y, 1), stop: s };
  });
  GEO.forEach(([name, lat, lon, water], i) => {
    const el = document.createElement('div'); el.className = 'lab geo' + (water ? ' water' : ''); el.textContent = name;
    L.appendChild(el); const [x, y] = lonlatPx(lat, lon);
    labels['g' + i] = { el, w: toWorld(x, y, water ? 2 : 25) };
  });
  const sea = document.createElement('div'); sea.className = 'lab sea'; sea.textContent = '해수면 0 m'; L.appendChild(sea);
  labels.sea = { el: sea };
  const pin = document.createElement('div'); pin.className = 'lab pin';
  pin.innerHTML = `<div class="tag"><small>해발</small><span></span></div><div class="stem"></div>`; L.appendChild(pin);
  labels.pin = { el: pin };
}
function buildStopList() {
  $('#stops').innerHTML = R.stops.map((s, i) =>
    `<li>${badge(s.name, i)}<span class="t">${esc(s.name)}</span><span class="v">${s.km.toFixed(1)} km · ${fmtM(s.el)} m</span></li>`).join('');
}
const badge = (name, i) => iconOf(name) ? `<img class="n ic" src="${esc(UP + iconOf(name))}" alt="">` : `<span class="n">${i + 1}</span>`;
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);   // place names come from data files
const fmtM = (m) => (m < 0 ? '−' : '') + Math.abs(Math.round(m)).toLocaleString('en-US');

function project(v) {
  const p = v.clone().project(camera), W = renderer.domElement.clientWidth, H = renderer.domElement.clientHeight;
  return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H, vis: p.z < 1 && Math.abs(p.x) < 1.15 && Math.abs(p.y) < 1.15 };
}

// ---------------- chart ----------------
function drawChart(cv, km, o) {
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
  const L = o.l, Rr = W - o.r, Tt = o.t, B = H - o.b;
  const C = J.chart, X = (k) => L + k / C.kmMax * (Rr - L), Y = (m) => B - (m - C.eMin) / (C.eMax - C.eMin) * (B - Tt);
  ctx.clearRect(0, 0, W, H);
  ctx.font = `${o.fs}px "Apple SD Gothic Neo"`; ctx.fillStyle = P.axis; ctx.textBaseline = 'middle';
  for (let m = C.eMin; m <= C.eMax; m += (o.ystep || C.eStep)) {
    ctx.strokeStyle = m === 0 ? P.sea : P.grid; ctx.lineWidth = m === 0 ? o.lw * 0.6 : 1.5;
    ctx.setLineDash(m === 0 ? [o.lw * 2, o.lw * 1.4] : []);
    ctx.beginPath(); ctx.moveTo(L, Y(m)); ctx.lineTo(Rr, Y(m)); ctx.stroke();
    ctx.textAlign = 'right'; ctx.fillStyle = m === 0 ? P.sea : P.axis; ctx.fillText(m.toLocaleString('en-US'), L - o.fs * 0.6, Y(m));
  }
  ctx.setLineDash([]);
  ctx.fillStyle = P.sea; ctx.textAlign = 'left'; ctx.font = `700 ${o.fs * 0.9}px "Apple SD Gothic Neo"`;
  if (C.seaKm != null) ctx.fillText('해수면 0 m', X(C.seaKm), Y(0) - o.fs * 0.8);
  ctx.font = `${o.fs}px "Apple SD Gothic Neo"`; ctx.fillStyle = P.axis; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let k = 0; k <= C.kmMax; k += C.kmStep) ctx.fillText(k.toLocaleString('en-US') + (k === C.kmMax ? ' km' : ''), X(k), B + o.fs * 0.5);
  ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText('m', L - o.fs * 0.6, Y(C.eMax) - o.fs * 0.9);

  const path = (k1) => { ctx.beginPath(); ctx.moveTo(X(0), Y(R.el[0]));
    for (let i = 0; i < R.km.length && R.km[i] <= k1; i += 3) ctx.lineTo(X(R.km[i]), Y(R.el[i]));
    ctx.lineTo(X(k1), Y(elevAtKm(k1))); };
  path(J.total); ctx.lineTo(X(J.total), B); ctx.lineTo(X(0), B); ctx.closePath(); ctx.fillStyle = P.area; ctx.fill();
  path(J.total); ctx.strokeStyle = P.areaLine; ctx.lineWidth = o.lw * 0.5; ctx.stroke();
  if (km > 0.05) {
    path(km); ctx.lineTo(X(km), B); ctx.lineTo(X(0), B); ctx.closePath();
    const gr = ctx.createLinearGradient(0, Tt, 0, B); gr.addColorStop(0, P.doneTop); gr.addColorStop(1, P.doneBot);
    ctx.fillStyle = gr; ctx.fill();
    path(km); ctx.strokeStyle = P.done; ctx.lineWidth = o.lw; ctx.lineJoin = 'round'; ctx.stroke();
  }
  R.stops.forEach((s, i) => {
    const done = km >= s.km - 0.2, x = X(s.km), peak = Math.max(...R.el.filter((_, j) => Math.abs(R.km[j] - s.km) < 6)), y = Math.min(Y(s.el) - o.dot * 2.6, Y(peak) - o.dot * 2.2);
    ctx.strokeStyle = done ? P.stopDone : P.stopTodo; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, Y(s.el)); ctx.lineTo(x, y); ctx.stroke();
    ctx.fillStyle = done ? P.stopDone : P.stopTodo; ctx.beginPath(); ctx.arc(x, y, o.dot, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `800 ${o.dot * 1.15}px "Apple SD Gothic Neo"`; ctx.textAlign = 'center'; ctx.fillText(i + 1, x, y + 1);
    if (o.names) { ctx.fillStyle = done ? P.nameDone : P.nameTodo; ctx.font = `700 ${o.fs}px "Apple SD Gothic Neo"`;
      const last = i === R.stops.length - 1, pre = i === R.stops.length - 2;
      ctx.textAlign = last ? 'right' : (pre ? 'right' : (i === 0 ? 'left' : 'center'));
      ctx.fillText(s.name, x + (i === 0 ? o.dot * 1.3 : last ? o.dot : pre ? -o.dot * 1.3 : 0), (i === 0 || pre) ? y : y - o.dot * 1.9); }
  });
  const mx = X(km), my = Y(elevAtKm(km));
  ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(142,47,32,.6)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx, B); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(216,64,42,.25)'; ctx.beginPath(); ctx.arc(mx, my, o.dot * 1.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(mx, my, o.dot * 0.75, 0, 7); ctx.fill();
  ctx.fillStyle = '#c0331f'; ctx.beginPath(); ctx.arc(mx, my, o.dot * 0.5, 0, 7); ctx.fill();
}

// ---------------- frame ----------------
function renderFrame(F) {
  F = clamp(F, 0, TOTAL_FRAMES - 1); window.lastFrame = F;
  const f = innerF(F); drawReading(F);
  const t = f / FPS, km = kmAt[f], c = cam[f];
  // camera
  const hd = c.dist * Math.cos(c.pitch);
  camera.position.set(c.t.x - Math.sin(c.h) * hd, c.t.y + c.dist * Math.sin(c.pitch), c.t.z - Math.cos(c.h) * hd);
  const ground = yOf(heightPx(camera.position.x + DW / 2, camera.position.z + HC / 2)) + 30;
  if (camera.position.y < ground) camera.position.y = ground;
  camera.lookAt(c.t);
  scene.fog.near = lerp(1400, 320, c.a || 0); scene.fog.far = lerp(4200, 1300, c.a || 0);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();

  // route progress
  const fi = idxAtKm(km), nSeg = routeW.length - 1;
  const cnt = Math.max(0, Math.min(nSeg, Math.ceil(fi)));
  lineDone.geometry.instanceCount = cnt; lineGlow.geometry.instanceCount = cnt;
  curtain.geometry.setDrawRange(0, cnt * 6); curtainEdge.geometry.instanceCount = cnt;
  const introA = smooth(clamp((t - 0.4) / 1.6, 0, 1));
  lineAll.material.opacity = 0.75 * introA;

  const mp = posAtKm(km);
  const s = clamp(c.dist * 0.0065, 1.6, 9);
  marker.position.copy(mp).add(new THREE.Vector3(0, 0.6, 0)); marker.scale.setScalar(s);
  const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 1.1);
  halo.position.copy(marker.position); const nn = phase[f].n, flick = 0.85 + 0.15 * Math.sin(t * 23) * Math.sin(t * 7.3);
  halo.scale.setScalar(s * lerp(9 + 4 * pulse, 15 * flick, nn)); halo.material.opacity = lerp(0.65 + 0.35 * pulse, flick, nn);
  applyLight(f, t);
  renderer.render(scene, camera);

  // labels
  for (const [k, L] of Object.entries(labels)) {
    if (!L.w) continue;
    const p = project(L.w);
    let op = p.vis ? 1 : 0;
    if (L.stop) {
      const reached = km >= L.stop.km - 0.3;
      op *= reached ? 1 : 0.55 * introA;
      L.el.style.transform = `translate(-50%,-100%) scale(${reached ? 1 : 0.85})`;
    } else op *= 0.9 * introA * clamp((c.dist - 260) / 300, 0.35, 1);
    L.el.style.left = p.x + 'px'; L.el.style.top = p.y + 'px'; L.el.style.opacity = op;
  }
  const el = elevAtKm(km), pp = project(marker.position);
  const journeyA = clamp((t - T.introEnd) / 1.5, 0, 1) * (1 - clamp((t - T.journeyEnd - 1.2) / 1.2, 0, 1));
  labels.pin.el.style.left = pp.x + 'px'; labels.pin.el.style.top = (pp.y - 16) + 'px';
  labels.pin.el.querySelector('span').textContent = fmtM(el) + ' m';
  labels.pin.el.querySelector('.stem').style.height = '118px';
  labels.pin.el.style.opacity = journeyA;
  const sp = project(new THREE.Vector3(mp.x, 0, mp.z));
  labels.sea.el.style.left = (sp.x + 70) + 'px'; labels.sea.el.style.top = sp.y + 'px';
  labels.sea.el.style.opacity = journeyA * clamp(-el / 60, 0, 1) * (sp.vis ? 1 : 0);

  // compass
  const a = project(c.t), b = project(c.t.clone().add(new THREE.Vector3(0, 0, -100)));
  $('#compass .needle').style.transform = `rotate(${Math.atan2(b.x - a.x, -(b.y - a.y))}rad)`;

  // left panel
  updatePalette(phase[f]);
  const ci = captionIdx(km);
  const next = CAPTIONS[ci + 1] ? CAPTIONS[ci + 1][0] : Infinity;
  const capEl = $('#caption'); capEl.textContent = CAPTIONS[ci][1];
  capEl.style.opacity = ci === 0 ? clamp((next - km) / 1.2, 0, 1) : Math.min(clamp((km - CAPTIONS[ci][0]) / 1.2, 0, 1), clamp((next - km) / 1.2, 0, 1));
  $('#elev').textContent = fmtM(el); $('#dist').textContent = km.toFixed(1);
  const lis = document.querySelectorAll('#stops li');
  R.stops.forEach((st, i) => {
    const next = R.stops[i + 1];
    lis[i].className = km >= st.km - 0.2 ? ((next && km < next.km - 0.2) || !next ? 'done now' : 'done') : '';
  });
  if (MODE === 'split') drawChart($('#chart'), km, { l: 96, r: 40, t: 110, b: 64, fs: 26, lw: 6, dot: 17, names: true });
  else {
    drawChart($('#stripChart'), km, { l: 150, r: 90, t: 175, b: 64, fs: 30, lw: 7, dot: 19, names: true, ystep: J.chart.stripStep });
    const sc = $('#stripChart').getContext('2d');
    sc.font = '800 46px "Apple SD Gothic Neo"'; sc.fillStyle = P.ink; sc.textAlign = 'left'; sc.textBaseline = 'alphabetic';
    sc.fillText(`해발 ${fmtM(el)} m`, 150, 70);
    sc.font = '700 38px "Nanum Myeongjo"'; sc.fillStyle = '#8e2f20';
    sc.font = '700 38px "Apple SD Gothic Neo"'; sc.fillStyle = P.ink2;
    sc.fillText(`${km.toFixed(0)} / ${J.total} km`, 600, 70);
    sc.font = '700 40px "Nanum Myeongjo"'; sc.fillStyle = P.accent;
    sc.globalAlpha = capEl.style.opacity; sc.fillText(CAPTIONS[ci][1], 1040, 70); sc.globalAlpha = 1;
  }
  $('#endcard').style.opacity = smooth(clamp((t - T.endIn) / 1.0, 0, 1));
  if (ER) { const s = F / FPS - (T.endIn + PF / FPS); for (const [e, t0, t1] of ERO) e.style.opacity = (0.4 + 0.6 * smooth(clamp((s - t0) / 0.5, 0, 1))) * (1 - 0.4 * smooth(clamp((s - t1) / 0.6, 0, 1))); }
  const tc = $('#titlecard'); if (tc) tc.style.opacity = 1 - smooth(clamp((t - 3.3) / 1.2, 0, 1));   // held over the opening overview, gone before the fly-in
  return true;
}

// ---------------- day / night ----------------
const mixC = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${c.length > 3 ? c[3].toFixed(3) : 1})`;
const hexC = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 1];
const PAL = {   // [day, night]
  axis: ['#8a7d68', '#8d98b0'], ink: ['#26211b', '#ece5d6'], ink2: ['#6b5f4d', '#a9b2c6'], accent: ['#8e2f20', '#f0906c'],
  line: ['#cdbf9f', '#3a4660'], mute: ['#9b8f7b', '#6f7a91'], nameDone: ['#2b2620', '#ece5d6'], nameTodo: ['#9b8f7b', '#6f7a91'],
  stopDone: ['#8e2f20', '#e0674a'], stopTodo: ['#c7b9a0', '#4d5872'], done: ['#a8321f', '#ff8a5c'], sea: ['#2a78be', '#73b8ff'],
};
const PALA = {
  grid: [[150, 130, 95, .28], [170, 185, 215, .16]], area: [[205, 184, 145, .42], [110, 125, 165, .28]],
  areaLine: [[160, 140, 105, .75], [150, 165, 200, .55]], doneTop: [[184, 60, 36, .45], [255, 138, 92, .38]], doneBot: [[184, 60, 36, .08], [255, 138, 92, .05]],
  strip: [[247, 241, 228, .9], [20, 27, 44, .86]],
};
function updatePalette(ph) {
  const n = ph.n;
  for (const [k, [a, b]] of Object.entries(PAL)) P[k] = css(mixC(hexC(a), hexC(b), n));
  for (const [k, [a, b]] of Object.entries(PALA)) P[k] = css(mixC(a, b, n));
  const left = $('#left');
  for (const k of ['ink', 'ink2', 'accent', 'line', 'mute']) left.style.setProperty('--' + k, P[k]);
  $('#veil').style.opacity = n;
  $('#strip').style.background = P.strip;
  const badge = $('#dayBadge');
  let slope = '';
  if (ph.walk) { const g = gradeAtKm(ph.km), pc = Math.round(Math.abs(g) * 100);
    slope = (g > 0.02 ? ` · 오르막 ▲${pc}%` : g < -0.02 ? ` · 내리막 ▼${pc}%` : g > FLAT ? ' · 완만한 오르막' : g < -FLAT ? ' · 완만한 내리막' : ' · 평지')
      + ` · 걸음 시속 ${toblerKmh(g).toFixed(1)} km`; }
  if (NIGHTS) {
    const day = NIGHTS.ordinals?.[ph.d] ? `${NIGHTS.ordinals[ph.d]} 날` : `${ph.d + 1}일째`;
    badge.querySelector('.d').textContent = `${day}${ph.night ? ' 밤' : ''}`;
    badge.querySelector('.tod').textContent = ph.night ? (ph.d === NIGHTS.ends.length - 1 ? J.finalLabel : (NIGHTS.restLabel || '쉬어 가는 밤')) : ph.tod;
    badge.classList.toggle('nightb', n > 0.5);
    $('#dayText').textContent = `${day} · ${ph.night ? '밤' : ph.tod}${slope}`;
  } else {
    badge.querySelector('.d').textContent = `약 ${ph.d + 1}일째`;
    badge.querySelector('.tod').textContent = ph.km >= J.total - 0.5 ? J.finalLabel : `도보 약 ${J.days}일 여정`;
    $('#dayText').textContent = `약 ${ph.d + 1}일째${slope}`;
  }
  if (MODE === 'integrated') badge.querySelector('.tod').textContent += slope.replace(/ · 걸음.*/, '');
}
const SKY = { day: [hexC('#8fb2d3'), hexC('#e4e2d6')], dusk: [hexC('#53618f'), hexC('#f2b07a')], night: [hexC('#070d1c'), hexC('#1f2a44')] };
const FOG = { day: new THREE.Color(0xd6dde0), dusk: new THREE.Color(0xd9a77f), night: new THREE.Color(0x131b2e) };
function applyLight(f, t) {
  const ph = phase[f], n = ph.n, el = Math.sin(Math.PI * clamp(ph.sArc, 0, 1));
  const low = clamp(1 - el / 0.45, 0, 1);                 // 1 near the horizon (golden light)
  const warm = low * (1 - n);
  sunL.intensity = 2.3 * (1 - n) * (0.45 + 0.55 * el);
  sunL.color.set(0xfff4e6).lerp(new THREE.Color(0xffa25a), warm * 0.85);
  sunL.position.set(900 * Math.cos(Math.PI * ph.sArc), 250 + 900 * el, 450);
  amb.intensity = lerp(2.25 * (0.8 + 0.2 * el), 0.42, n);
  amb.color.set(0xffffff).lerp(new THREE.Color(0xffd6b0), warm * 0.5).lerp(new THREE.Color(0x8ea2d8), n);
  moonL.intensity = 1.1 * n;
  // sky + fog
  const duskW = Math.max(warm, n * (1 - n) * 4 * 0.7);
  const top = mixC(mixC(SKY.day[0], SKY.dusk[0], duskW), SKY.night[0], n), bot = mixC(mixC(SKY.day[1], SKY.dusk[1], duskW), SKY.night[1], n);
  $('#right').style.background = `linear-gradient(${css(top)} 0%, ${css(bot)} 62%, ${css(bot)} 100%)`;
  scene.fog.color.copy(FOG.day).lerp(FOG.dusk, duskW).lerp(FOG.night, n);
  $('#stars').style.opacity = n;
  $('#nightTint').style.opacity = n * 0.35;
}
function buildStars() {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sh = [];
  for (let i = 0; i < 260; i++) { const a = 0.35 + rnd() * 0.65; sh.push(`${(rnd() * 1920) | 0}px ${(rnd() * 620) | 0}px 0 ${rnd() < 0.08 ? 1 : 0}px rgba(255,255,255,${a.toFixed(2)})`); }
  $('#stars .dots').style.boxShadow = sh.join(',');
}

init().catch((e) => { console.error(e); window.initError = String(e); });
