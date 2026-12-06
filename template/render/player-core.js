// Player arithmetic with no DOM in it, so node --test can run it (tests/player-core.test.mjs).

export function chapterIndexAt(chapters, frame) {
  let i = 0;
  for (let k = 0; k < chapters.length; k++) if (chapters[k].frame <= frame) i = k;
  return i;
}

// "Previous": back to the start of this chapter, or to the chapter before when this one has only just begun.
export function prevTarget(chapters, frame, fps) {
  if (!chapters.length) return 0;
  const i = chapterIndexAt(chapters, frame);
  if (frame - chapters[i].frame > 2 * fps) return chapters[i].frame;
  return i > 0 ? chapters[i - 1].frame : 0;
}

export function nextTarget(chapters, frame) {
  const i = chapterIndexAt(chapters, frame);
  return i < chapters.length - 1 ? chapters[i + 1].frame : frame;
}

export function lineAt(lines, t) {
  return (lines || []).find((l) => t >= l.t && t < l.t + l.dur) || null;
}

// Bible passages and notes from sources.json, each placed at a km of the route. Entries that cannot be placed are left out.
export function resolveCards(sources, places) {
  const list = (v) => (Array.isArray(v) ? v : []);
  const kmOf = (at) => {
    if (!at || typeof at !== 'object') return null;
    if (typeof at.stop === 'string') { const p = places.find((x) => x.name === at.stop); return p ? p.km : null; }
    return typeof at.km === 'number' && Number.isFinite(at.km) ? at.km : null;
  };
  const cards = [];
  const add = (kind, items, titleKey) => list(items).forEach((x) => {
    if (!x || typeof x.text !== 'string' || !x.text.trim()) return;
    const km = kmOf(x.at); if (km == null) return;
    cards.push({ km, kind, title: String(x[titleKey] ?? ''), text: x.text });
  });
  add('passage', sources?.passages, 'ref'); add('note', sources?.notes, 'title');
  return cards.sort((a, b) => a.km - b.km);
}

// span: how many km past its place a card stays up (the player gives a short stretch, so a card does not sit over the map for the whole leg)
export function cardAt(cards, km, span = Infinity) {
  let hit = null;
  for (const c of cards) if (c.km <= km + 0.05) hit = c;
  return hit && km - hit.km <= span ? hit : null;
}

export function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
