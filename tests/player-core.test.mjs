import test from 'node:test';
import assert from 'node:assert/strict';
import { chapterIndexAt, prevTarget, nextTarget, lineAt, resolveCards, cardAt, fmtTime } from '../template/render/player-core.js';

const ch = [{ name: 'a', frame: 0 }, { name: 'b', frame: 300 }, { name: 'c', frame: 900 }];

test('chapterIndexAt', () => {
  assert.equal(chapterIndexAt(ch, 0), 0); assert.equal(chapterIndexAt(ch, 299), 0);
  assert.equal(chapterIndexAt(ch, 300), 1); assert.equal(chapterIndexAt(ch, 5000), 2);
  assert.equal(chapterIndexAt([], 10), 0);
});
test('prevTarget and nextTarget', () => {
  assert.equal(prevTarget(ch, 330, 30), 0);     // one second into b: go to the chapter before
  assert.equal(prevTarget(ch, 361, 30), 300);   // more than two seconds in: back to the start of b
  assert.equal(prevTarget(ch, 10, 30), 0);
  assert.equal(prevTarget(ch, 100, 30), 0);
  assert.equal(nextTarget(ch, 10), 300); assert.equal(nextTarget(ch, 950), 950);
});
test('lineAt', () => {
  const L = [{ t: 1, dur: 2, text: 'x' }, { t: 5, dur: 1, text: 'y' }];
  assert.equal(lineAt(L, 0.5), null); assert.equal(lineAt(L, 1).text, 'x'); assert.equal(lineAt(L, 3), null);
  assert.equal(lineAt(L, 5.9).text, 'y'); assert.equal(lineAt([], 1), null); assert.equal(lineAt(null, 1), null);
});
test('resolveCards skips entries it cannot place', () => {
  const places = [{ name: '우르', km: 0 }, { name: '하란', km: 999 }];
  const cards = resolveCards({
    passages: [{ ref: '창 11:31', text: 't', at: { stop: '하란' } }, { ref: 'x', text: 't', at: { stop: '없는곳' } }, null, { ref: 'y', text: 't' }],
    notes: [{ title: '강', text: 'n', at: { km: 480 } }, { title: 'bad', text: 'n', at: { km: 'a' } }, { title: 'empty', text: '', at: { km: 3 } }],
  }, places);
  assert.deepEqual(cards.map((c) => [c.km, c.kind, c.title]), [[480, 'note', '강'], [999, 'passage', '창 11:31']]);
  assert.deepEqual(resolveCards(null, places), []);
  assert.deepEqual(resolveCards({ passages: 'x', notes: 3 }, places), []);
  assert.equal(cardAt(cards, 100), null); assert.equal(cardAt(cards, 480).title, '강'); assert.equal(cardAt(cards, 999).title, '창 11:31');
  assert.equal(cardAt(cards, 998.96).title, '창 11:31');
  assert.equal(cardAt(cards, 480, 40).title, '강'); assert.equal(cardAt(cards, 700, 40), null);
});
test('fmtTime', () => {
  assert.equal(fmtTime(64.2), '1:04'); assert.equal(fmtTime(180), '3:00'); assert.equal(fmtTime(0), '0:00');
});
