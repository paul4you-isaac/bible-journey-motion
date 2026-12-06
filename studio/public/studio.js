// Studio page. All data goes on screen through textContent / value, never as HTML.
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn); else if (k in e) e[k] = v; else e.setAttribute(k, v); }
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
};
async function api(method, url, body) {
  const opt = { method, headers: {} };
  if (body instanceof Blob) opt.body = body; else if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
  const r = await fetch(url, opt); let j = null; try { j = await r.json(); } catch { /* no body */ }
  if (!r.ok) throw new Error(j?.error || `요청이 실패했습니다 (${r.status})`);
  return j;
}
const say = (id, text, kind = '') => { const m = $(id); m.textContent = text; m.className = 'msg ' + kind; };
const fmt = (n) => (n == null ? '–' : n.toFixed(2));

let S = null;                 // last state from the server
let src = null, rows = [];    // what is being edited: sources, script lines
let dirtyLines = false, dirtyVoice = false, dirtySpec = false;   // edits not yet saved: a redraw must not wipe them
const heardBy = new Map();     // line number -> result of the last transcription check (redraws must not lose it)

// ---------- preview ----------
const frameWin = () => $('#preview').contentWindow;
function reloadPreview() {
  let f = 0; try { f = frameWin().player?.frame || 0; } catch { /* not loaded */ }
  const fr = $('#preview');
  fr.addEventListener('load', () => { const t = setInterval(() => { try { if (frameWin().player) { clearInterval(t); frameWin().player.seek(f); } } catch { clearInterval(t); } }, 200); setTimeout(() => clearInterval(t), 20000); }, { once: true });
  fr.contentWindow.location.reload();
}
function previewAt(at) {       // show the place an item is attached to
  try {
    const w = frameWin(), J = w.JOURNEY; if (!w.player || !J) return;
    let km = at?.km; if (at?.stop != null) km = J.places.find((p) => p.name === at.stop)?.km;
    if (km == null) return;
    let lo = 0, hi = J.totalFrames - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (w.frameInfo(m).km >= km - 0.05) hi = m; else lo = m + 1; }
    w.player.pause(); w.player.seek(lo);
  } catch { /* preview not ready */ }
}

// ---------- sources ----------
function placeFields(item, onChange) {
  const sel = el('select', { 'aria-label': '붙일 곳' }, S.stops.map((s) => el('option', { value: 's:' + s.name, textContent: s.name })), el('option', { value: 'km', textContent: 'km로 지정' }));
  const km = el('input', { type: 'number', min: 0, max: S.totalKm, step: 1, 'aria-label': 'km' });
  const sync = () => { const isKm = sel.value === 'km'; km.hidden = !isKm; item.at = isKm ? { km: Number(km.value) || 0 } : { stop: sel.value.slice(2) }; onChange?.(); };
  if (item.at?.stop != null && S.stops.some((s) => s.name === item.at.stop)) sel.value = 's:' + item.at.stop;
  else if (typeof item.at?.km === 'number') { sel.value = 'km'; km.value = item.at.km; }
  else { sel.value = 's:' + S.stops[S.stops.length - 1].name; }
  sel.addEventListener('change', sync); km.addEventListener('input', sync); sync();
  return [el('label', {}, '붙일 곳', sel), km, el('button', { type: 'button', class: 'small', textContent: '미리보기에서 보기', on: { click: () => previewAt(item.at) } })];
}
function drawSources() {
  const maps = $('#maps'); maps.textContent = '';
  src.maps.forEach((m, i) => maps.append(el('div', { class: 'item' }, el('div', { class: 'row' },
    el('img', { class: 'thumb', src: '/p/' + m.file, alt: '' }),
    el('input', { type: 'text', class: 'grow', value: m.title, placeholder: '제목', 'aria-label': '지도 제목', on: { input: (e) => { m.title = e.target.value; } } }),
    el('button', { type: 'button', class: 'small', textContent: '목록에서 빼기', on: { click: () => { src.maps.splice(i, 1); drawSources(); } } })))));
  const P = $('#passages'); P.textContent = '';
  src.passages.forEach((p, i) => P.append(el('div', { class: 'item' },
    el('label', {}, '장절', el('input', { type: 'text', value: p.ref, placeholder: '예: 창 11:31', on: { input: (e) => { p.ref = e.target.value; } } })),
    el('label', {}, '본문', el('textarea', { value: p.text, rows: 3, on: { input: (e) => { p.text = e.target.value; } } })),
    el('div', { class: 'row' }, placeFields(p),
      el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: !!p.endCard, on: { change: (e) => { src.passages.forEach((x) => { x.endCard = false; }); p.endCard = e.target.checked; drawSources(); } } }), '끝 화면에 사용'),
      el('button', { type: 'button', class: 'small', textContent: '삭제', on: { click: () => { src.passages.splice(i, 1); drawSources(); } } })))));
  const N = $('#notes'); N.textContent = '';
  src.notes.forEach((n, i) => N.append(el('div', { class: 'item' },
    el('label', {}, '제목', el('input', { type: 'text', value: n.title, on: { input: (e) => { n.title = e.target.value; } } })),
    el('label', {}, '내용', el('textarea', { value: n.text, rows: 3, on: { input: (e) => { n.text = e.target.value; } } })),
    el('div', { class: 'row' }, placeFields(n), el('button', { type: 'button', class: 'small', textContent: '삭제', on: { click: () => { src.notes.splice(i, 1); drawSources(); } } })))));
  const I = $('#icons'); I.textContent = '';
  S.stops.forEach((s) => {
    const f = src.icons[s.name];
    const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', on: { change: async (e) => {
      try { src.icons[s.name] = await upload('icon', e.target.files[0]); drawSources(); say('#sourcesMsg', '아이콘을 올렸습니다. "소스 저장"을 눌러야 반영됩니다.'); } catch (err) { say('#sourcesMsg', err.message, 'err'); } } } });
    I.append(el('div', { class: 'item' }, el('div', { class: 'row' },
      f ? el('img', { class: 'thumb', src: '/p/' + f, alt: '' }) : el('span', { class: 'chip', textContent: '숫자 원' }),
      el('b', { class: 'grow', textContent: s.name }), el('label', { class: 'filebtn' }, f ? '바꾸기' : '그림 올리기', file),
      f ? el('button', { type: 'button', class: 'small', textContent: '빼기', on: { click: () => { delete src.icons[s.name]; drawSources(); } } }) : null)));
  });
}
async function upload(kind, file) {
  if (!file) throw new Error('파일을 고르지 않았습니다');
  if (file.size > 10e6) throw new Error('파일이 너무 큽니다 (10 MB까지)');
  return (await api('POST', `/api/upload?kind=${kind}&name=${encodeURIComponent(file.name)}`, file)).file;
}

// ---------- script ----------
function drawLines() {
  const box = $('#lines'); box.textContent = '';
  rows.forEach((r, i) => {
    const sv = r.from != null && !r.changed ? S.lines[r.from] : null;       // server facts for an untouched line
    const state = r.from == null ? 'none' : r.changed ? 'stale' : sv.state;
    const chip = { none: ['음성 없음', ''], ok: ['음성 있음', 'ok'], stale: ['문장이 바뀜', 'stale'] }[state];
    const h = sv ? heardBy.get(r.from) : null;
    const heard = el('span', { class: 'num' + (h && !h.match ? ' warn' : ''), textContent: h ? (h.match ? '받아쓰기가 원고와 같습니다' : `다르게 들립니다: ${h.heard}`) : '' });
    const chipEl = el('span', { class: 'chip ' + chip[1], textContent: chip[0] });
    const paid = (label) => label !== '듣기';
    const act = (label, fn, need) => el('button', { type: 'button', class: 'small' + (paid(label) ? ' act' : ''), textContent: label, disabled: (paid(label) && (dirtyLines || !S.hasKey)) || (need && !sv?.dur), on: { click: fn } });
    box.append(el('div', { class: 'item' + (sv?.warn ? ' warn' : '') },
      el('div', { class: 'row' },
        el('label', {}, '시작(초)', el('input', { type: 'number', min: 0, step: 0.1, value: r.t, on: { input: (e) => { r.t = Number(e.target.value); touch(); } } })),
        el('button', { type: 'button', class: 'small', textContent: '이 km에 맞추기', on: { click: async () => {
          const ans = prompt(`몇 km 지점에 닿을 때 시작할까요? (0–${S.totalKm})`); if (ans == null || !ans.trim()) return;
          const km = Number(ans); if (!Number.isFinite(km)) return say('#linesMsg', 'km는 숫자로 적어 주세요.', 'err');
          try { const k = await api('GET', '/api/kmtime?km=' + km); if (k.t != null) { r.t = k.t; touch(); drawLines(); } } catch (e) { say('#linesMsg', e.message, 'err'); } } } }),
        chipEl,
        el('span', { class: 'num', textContent: sv?.dur != null ? `길이 ${fmt(sv.dur)}초` : '' }),
        el('span', { class: 'num' + (sv?.warn ? ' warn' : ''), textContent: sv?.gap != null ? `여유 ${fmt(sv.gap)}초${sv.warn ? ' · 다음 줄과 겹칩니다' : ''}` : '' })),
      el('textarea', { value: r.text, rows: 2, 'aria-label': `${i + 1}번째 줄 문장`, on: { input: (e) => { r.text = e.target.value; r.changed = true; chipEl.textContent = '문장이 바뀜'; chipEl.className = 'chip stale'; touch(); } } }),
      el('div', { class: 'row' },
        act('듣기', () => { const a = $('#listen'); a.src = `/p/audio/narration/n${String(r.from).padStart(2, '0')}.mp3?v=${sv.v}`; a.play(); }, true),
        act('다시 만들기', () => { if (dirtyVoice) return say('#linesMsg', '성우 탭에 저장하지 않은 변경이 있습니다. 먼저 "성우 저장"을 눌러 주세요.', 'err'); heardBy.delete(r.from); return runJob(() => api('POST', `/api/line/${r.from}/tts`), '#linesMsg'); }, false),
        act('받아쓰기 확인', () => runJob(() => api('POST', `/api/line/${r.from}/stt`), '#linesMsg', (res) => { heardBy.set(r.from, res); drawLines(); }), true),
        el('button', { type: 'button', class: 'small', textContent: '삭제', on: { click: () => { rows.splice(i, 1); touch(); drawLines(); } } }), heard)));
  });
  $('#saveLines').disabled = !dirtyLines;
}
function touch() {
  if (dirtyLines) return;      // no redraw here: it would take the cursor out of the field being typed in
  dirtyLines = true; say('#linesMsg', '저장하지 않은 변경이 있습니다. 저장한 뒤에 음성을 만들 수 있습니다.');
  $('#saveLines').disabled = false; document.querySelectorAll('#lines button.act').forEach((b) => { b.disabled = true; });
}

// ---------- voice ----------
const VF = [['#vStab', 'stability', '#oStab'], ['#vSim', 'similarity', '#oSim'], ['#vStyle', 'style', '#oStyle'], ['#vSpeed', 'speed', '#oSpeed']];
function drawVoice() {
  if (dirtyVoice) return;
  $('#vId').value = S.voice.voice; $('#vName').value = S.voice.name;
  VF.forEach(([i, k, o]) => { $(i).value = S.voice[k]; $(o).textContent = Number(S.voice[k]).toFixed(2); });
}
const picked = new Set();
function drawVoices(list) {
  const box = $('#voices'); box.textContent = ''; picked.clear();
  if (!list.length) box.append(el('p', { class: 'hint', textContent: '찾은 성우가 없습니다.' }));
  list.forEach((v) => box.append(el('div', { class: 'item' }, el('div', { class: 'row' },
    el('label', { class: 'chk' }, el('input', { type: 'checkbox', 'aria-label': `${v.name} 후보로`, on: { change: (e) => { e.target.checked ? picked.add(v.id) : picked.delete(v.id); } } }), '후보'),
    el('b', { textContent: v.name }), el('span', { class: 'num', textContent: [v.gender, v.age, v.category].filter(Boolean).join(' · ') }),
    /^https:\/\//.test(v.preview) ? el('button', { type: 'button', class: 'small', textContent: '미리 듣기', on: { click: () => { const a = $('#listen'); a.src = v.preview; a.play(); } } }) : null,
    el('button', { type: 'button', class: 'small', textContent: '이 성우로', on: { click: () => { $('#vId').value = v.id; $('#vName').value = v.name; dirtyVoice = true; say('#voiceMsg', '"성우 저장"을 눌러야 정해집니다.'); } } })),
    v.desc ? el('p', { class: 'hint', textContent: v.desc }) : null)));
}

// ---------- export ----------
function drawExport() {
  const mb = (n) => (n / 1e6).toFixed(1) + ' MB';
  $('#musicState').textContent = S.files.music ? `music.mp3가 있습니다 (${mb(S.files.music)}).` : '음악 파일이 없습니다. 없어도 나레이션만으로 믹스할 수 있습니다.';
  if (!dirtySpec) $('#spec').value = S.files.spec;
  const missing = S.lines.filter((l) => l.dur == null).length, stale = S.lines.filter((l) => l.state === 'stale').length, over = S.lines.filter((l) => l.warn).length;
  $('#mixState').textContent = (S.files.mix ? `mix.m4a가 있습니다 (${new Date(S.files.mixTime).toLocaleString('ko-KR')}). ` : '아직 믹스가 없습니다. ')
    + (missing ? `음성이 없는 줄이 ${missing}개 있습니다. ` : '') + (stale ? `문장이 바뀐 뒤 음성을 다시 만들지 않은 줄이 ${stale}개 있습니다. ` : '') + (over ? `다음 줄과 겹치는 줄이 ${over}개 있습니다.` : '');
  $('#doMix').disabled = !!missing || !S.lines.length;
  $('#playerState').textContent = S.files.player ? `만들어 둔 플레이어가 있습니다: ${S.files.playerPath}` : '아직 만들지 않았습니다.';
  $('#videoState').textContent = S.files.videos.length ? `output 폴더: ${S.files.videos.join(', ')}` : '분할·통합 mp4를 굽습니다. 20–40분쯤 걸립니다.';
  for (const id of ['#genMusic', '#voiceAll', '#vSearch', '#vSample']) $(id).disabled = !S.hasKey;
}

// ---------- jobs ----------
let polling = null;
function showJob(j) {
  const box = $('#job'); if (!j) { box.hidden = true; return; }
  box.hidden = false; box.className = j.state === 'failed' ? 'failed' : '';
  $('#jobLabel').textContent = `${j.label} · ${{ running: '진행 중…', done: '끝났습니다', failed: '실패했습니다' }[j.state]}`;
  const bar = $('#jobBar'); bar.hidden = j.state !== 'running'; if (j.progress != null) bar.value = j.progress; else bar.removeAttribute('value');
  $('#jobLog').textContent = j.log.join('\n');
  clearTimeout(hideJob); if (j.state === 'done') hideJob = setTimeout(() => { box.hidden = true; }, 6000);   // a failure stays until it is clicked
}
let hideJob = null;
$('#job').addEventListener('click', () => { if (!$('#job').className || $('#job').className === 'failed') $('#job').hidden = !!S?.job && S.job.state !== 'running' ? true : $('#job').hidden; });
$('#job').title = '끝난 작업 알림은 누르면 닫힙니다';
function watchJob() {            // follow the running job to its end
  return new Promise((resolve, reject) => {
    clearInterval(polling);
    polling = setInterval(async () => {
      try {
        const { job } = await api('GET', '/api/job'); showJob(job);
        if (job && job.state !== 'running') { clearInterval(polling); job.state === 'done' ? resolve(job) : reject(new Error(job.log[job.log.length - 1] || '작업이 실패했습니다')); }
      } catch (e) { clearInterval(polling); reject(e); }
    }, 700);
  });
}
function runJob(start, msgId, onDone) {
  return (async () => {
    try {
      await start();
      await watchJob().then(async (job) => { await refresh(); onDone?.(job.result || {}); say(msgId, `${job.label}: 끝났습니다.`, 'ok'); });
    } catch (e) { say(msgId, e.message, 'err'); }
  })();
}

// ---------- state ----------
function adopt(state, { keepSources = false, keepLines = false } = {}) {
  S = state; $('#projName').textContent = S.name; $('#keyNote').hidden = S.hasKey;
  if (!keepSources || !src) { src = structuredClone(S.sources); drawSources(); }
  if (!keepLines) { rows = S.lines.map((l, i) => ({ t: l.t, text: l.text, from: i, changed: false })); dirtyLines = false; }
  drawLines(); drawVoice(); drawExport(); showJob(S.job);
  let le = $('#linesErr'); if (!le) { le = el('div', { id: 'linesErr', class: 'note warn', role: 'alert' }); $('#tab-script').prepend(le); }
  le.hidden = !S.linesError; le.textContent = S.linesError || ''; $('#addLine').disabled = !!S.linesError;
}
async function refresh() { adopt(await api('GET', '/api/state'), { keepSources: true, keepLines: dirtyLines }); }

// ---------- wiring ----------
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== 'tab-' + b.dataset.tab; });
}));
$('#reload').addEventListener('click', reloadPreview);
$('#mapFile').addEventListener('change', async (e) => {
  try { const f = e.target.files[0]; src.maps.push({ file: await upload('map', f), title: f.name.replace(/\.[^.]*$/, '') }); drawSources(); say('#sourcesMsg', '지도를 올렸습니다. "소스 저장"을 눌러야 목록에 남습니다.'); }
  catch (err) { say('#sourcesMsg', err.message, 'err'); } e.target.value = '';
});
$('#addPassage').addEventListener('click', () => { src.passages.push({ ref: '', text: '', at: null, endCard: false }); drawSources(); });
$('#addNote').addEventListener('click', () => { src.notes.push({ title: '', text: '', at: null }); drawSources(); });
$('#saveSources').addEventListener('click', async () => {
  try { const st = await api('PUT', '/api/sources', src); src = null; adopt(st, { keepLines: dirtyLines }); say('#sourcesMsg', '저장했습니다. 미리보기를 새로 불러옵니다.', 'ok'); reloadPreview(); }
  catch (e) { say('#sourcesMsg', e.message, 'err'); }
});
$('#addLine').addEventListener('click', () => { rows.push({ t: (rows[rows.length - 1]?.t ?? 0) + 10, text: '', from: null, changed: true }); touch(); drawLines(); });
$('#saveLines').addEventListener('click', async () => {
  try { const st = await api('PUT', '/api/lines', rows.map((r) => ({ t: r.t, text: r.text, from: r.from }))); heardBy.clear(); adopt(st, { keepSources: true }); say('#linesMsg', '저장했습니다.', 'ok'); reloadPreview(); }
  catch (e) { say('#linesMsg', e.message, 'err'); }
});
VF.forEach(([i, , o]) => $(i).addEventListener('input', () => { $(o).textContent = Number($(i).value).toFixed(2); }));
const voiceForm = () => ({ voice: $('#vId').value.trim(), name: $('#vName').value, stability: +$('#vStab').value, similarity: +$('#vSim').value, style: +$('#vStyle').value, speed: +$('#vSpeed').value });
['#vId', '#vName', '#vStab', '#vSim', '#vStyle', '#vSpeed'].forEach((i) => $(i).addEventListener('input', () => { dirtyVoice = true; }));
$('#spec').addEventListener('input', () => { dirtySpec = true; });
$('#saveVoice').addEventListener('click', async () => { try { const st = await api('PUT', '/api/voice', voiceForm()); dirtyVoice = false; adopt(st, { keepSources: true, keepLines: dirtyLines }); say('#voiceMsg', '저장했습니다.', 'ok'); } catch (e) { say('#voiceMsg', e.message, 'err'); } });
$('#voiceAll').addEventListener('click', () => {
  if (dirtyLines) return say('#voiceMsg', '대본에 저장하지 않은 변경이 있습니다. 먼저 저장해 주세요.', 'err');
  if (dirtyVoice) return say('#voiceMsg', '성우 설정에 저장하지 않은 변경이 있습니다. 먼저 "성우 저장"을 눌러 주세요.', 'err');
  if (!confirm(`대본 ${S.lines.length}줄을 지금 성우로 모두 다시 만듭니다. ElevenLabs 사용량이 듭니다. 계속할까요?`)) return;
  runJob(() => api('POST', '/api/voice/all', { confirm: true }), '#voiceMsg');
});
$('#vSearch').addEventListener('click', async () => {
  say('#voiceMsg', '찾는 중…');
  try { drawVoices((await api('GET', `/api/voices?q=${encodeURIComponent($('#vq').value)}${$('#vMine').checked ? '&mine=1' : ''}`)).voices); say('#voiceMsg', ''); } catch (e) { say('#voiceMsg', e.message, 'err'); }
});
$('#vSample').addEventListener('click', () => runJob(() => api('POST', '/api/voice/sample', { ids: [...picked], settings: voiceForm() }), '#voiceMsg', (res) => {
  const box = $('#samples'); box.textContent = '';
  (res.samples || []).forEach((s) => box.append(el('div', { class: 'item' }, el('div', { class: 'row' }, el('span', { class: 'num grow', textContent: s.id }), el('audio', { controls: true, preload: 'none', src: `/p/${s.file}?v=${Date.now()}` })))));
}));
$('#musicFile').addEventListener('change', async (e) => {
  try { adopt(await api('POST', '/api/music/upload', e.target.files[0]), { keepSources: true, keepLines: dirtyLines }); } catch (err) { $('#musicState').textContent = err.message; } e.target.value = '';
});
$('#saveSpec').addEventListener('click', async () => { try { const st = await api('PUT', '/api/music/spec', { text: $('#spec').value }); dirtySpec = false; adopt(st, { keepSources: true, keepLines: dirtyLines }); $('#musicState').textContent = '음악 설정을 저장했습니다.'; } catch (e) { $('#musicState').textContent = e.message; } });
const expMsg = el('span', { id: 'expMsg', class: 'msg', role: 'status' }); $('#tab-export').append(expMsg);
$('#genMusic').addEventListener('click', () => { if (dirtySpec) return say('#expMsg', '음악 설정에 저장하지 않은 변경이 있습니다. 먼저 "설정 저장"을 눌러 주세요.', 'err'); if (confirm('저장된 음악 설정으로 음악을 새로 만듭니다. ElevenLabs 유료 호출입니다. 계속할까요?')) runJob(() => api('POST', '/api/music/generate', { confirm: true }), '#expMsg'); });
$('#doMix').addEventListener('click', () => runJob(() => api('POST', '/api/mix'), '#expMsg').then(reloadPreview));
$('#doBuild').addEventListener('click', () => runJob(() => api('POST', '/api/build'), '#expMsg'));
$('#doVideo').addEventListener('click', () => { if (confirm('분할·통합 영상을 굽습니다. 20–40분쯤 걸리고 그동안 다른 작업은 할 수 없습니다. 계속할까요?')) runJob(() => api('POST', '/api/video', { confirm: true }), '#expMsg'); });
addEventListener('beforeunload', (e) => { if (dirtyLines || dirtyVoice || dirtySpec) e.preventDefault(); });

api('GET', '/api/state').then((s) => { adopt(s); if (s.job?.state === 'running') watchJob().then(refresh, refresh); }).catch((e) => { document.body.prepend(el('div', { class: 'note warn', textContent: e.message })); });
