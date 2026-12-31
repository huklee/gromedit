// node --test tests/ops.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as o from '../web/js/ops.js';
const A = { id: 'a', src: 's', in: 10, out: 14, bgm: 'riley', title: 'T', subs: [[10, 11, 'x'], [11.5, 13, 'y', '0x9BDCFF']], narr: [[0, 1, 'n'], [1, 4, 'm']], sfx: [[0, 'ding'], [3, 'boing']] };
const B = { id: 'b', src: 's', in: 0, out: 2 }, C = { id: 'c', src: 's', in: 5, out: 6, bgm: 'duck' };
const L = [A, B, C], total = l => o.starts(l).at(-1);

test('length rounds halves like Python', () => { assert.equal(o.len({ in: 0, out: .75 }), 22 / 30); assert.equal(o.len({ in: 0, out: .25 }), 8 / 30); assert.equal(o.len({ in: 0, out: 2, speed: .5 }), 4); });
test('split keeps the total and does not repeat music, title or sounds', () => {
  const [l, r, ...rest] = o.split(L, 0, 2);
  assert.equal(total([l, r, ...rest]), total(L));
  assert.deepEqual([l.out, r.in, r.out], [12, 12, 14]);
  assert.equal(l.bgm, 'riley'); assert.equal(r.bgm, undefined); assert.equal(r.title, undefined); assert.notEqual(l.id, r.id);
  assert.deepEqual(l.sfx, [[0, 'ding']]); assert.deepEqual(r.sfx, [[1, 'boing']]);
  assert.deepEqual(l.narr, [[0, 1, 'n'], [1, 2, 'm']]); assert.deepEqual(r.narr, [[0, 2, 'm']]);
  assert.deepEqual(o.texts(l).filter(t => t.kind === 'subs').map(t => [t.a, t.b]), [[0, 1], [1.5, 2]]);
  assert.deepEqual(o.texts(r).filter(t => t.kind === 'subs').map(t => [t.a, t.b]), [[0, 1]]);
});
test('split of a still starts from the same picture', () => { const [l, r] = o.split([{ id: 'p', src: 's', in: 3, out: 5, freeze: true }], 0, .5, true); assert.deepEqual([l.in, l.out, r.in, r.out], [3, 3.5, 3, 4.5]); });
test('split too near an edge does nothing', () => assert.equal(o.split(L, 0, .05), L));
test('music stays where it was when its cut leaves', () => {
  assert.equal(o.remove(L, 0)[0].bgm, 'riley'); assert.equal(o.remove(L, 0)[1].bgm, 'duck');
  const m = o.move(L, 0, 1); assert.deepEqual(m.map(c => [c.id, c.bgm]), [['b', 'riley'], ['a', undefined], ['c', 'duck']]);
  assert.deepEqual(o.move(L, 1, 0).map(c => [c.id, c.bgm]), [['b', 'riley'], ['a', undefined], ['c', 'duck']]);
  assert.deepEqual(o.move(L, 2, 0).map(c => [c.id, c.bgm]), [['c', 'riley'], ['a', undefined], ['b', undefined]]);
});
test('a track used again resumes', () => { const m = o.music([A, C, { ...B, bgm: 'riley' }]); assert.deepEqual(m.map(p => [p.key, p.a, p.b, p.off]), [['riley', 0, 4, 0], ['duck', 4, 5, 0], ['riley', 5, 7, 4]]); });
test('a song can start anywhere, and that goes with its marker', () => {
  const M = [{ ...A, bgm_in: 32.5 }, C, { ...B, bgm: 'riley' }, { ...B, id: 'd', bgm: 'riley', bgm_in: 0 }];
  assert.deepEqual(o.music(M).map(p => p.off), [32.5, 0, 36.5, 0]);
  const l = o.remove([{ ...A, bgm_in: 32.5 }, B], 0); assert.deepEqual([l[0].bgm, l[0].bgm_in], ['riley', 32.5]);
  const m = o.move([{ ...A, bgm_in: 32.5 }, B], 1, 0); assert.deepEqual(m.map(c => [c.bgm, c.bgm_in]), [['riley', 32.5], [undefined, undefined]]);
  for (const c of [o.split([{ ...A, bgm_in: 5 }], 0, 2)[1], o.duplicate([{ ...A, bgm_in: 5 }], 0)[1]]) assert.equal('bgm_in' in c, false);
});
test('fades follow their song, and the last one belongs to the film', () => {
  const F = [{ ...A, bgm_fade_in: true, bgm_fade_out: true }, { ...C, bgm_fade_out: true }], [p, q] = o.music(F), at = (x, t) => o.fade(F, x, t);
  assert.deepEqual([0, 1, 2, 3, 4].map(t => at(p, t)), [0, .5, 1, .5, 0]); assert.deepEqual([4, 4.9].map(t => at(q, t)), [1, 1]);
  assert.equal(o.fade([A, C], o.music([A, C])[0], 0), 1); const l = o.remove([F[0], B, C], 0)[0]; assert.deepEqual([l.bgm_fade_in, l.bgm_fade_out], [true, true]);
  assert.equal(o.duplicate(F, 0)[1].bgm_fade_in, undefined); assert.equal(o.split(F, 0, 2)[1].bgm_fade_out, undefined);
});
test('trim stays inside the source and drops sounds past the end', () => {
  assert.equal(o.trim(L, 0, 'out', 99, 20)[0].out, 20); assert.equal(o.trim(L, 0, 'in', -3, 20)[0].in, 0);
  const s = o.trim(L, 0, 'out', 9, 20)[0]; assert.equal(s.out, 10.2); assert.deepEqual(s.sfx, [[0, 'ding']]);
});
test('speed moves narration with the picture', () => { const c = o.speed(L, 0, 2)[0]; assert.equal(o.len(c), 2); assert.deepEqual(c.narr[1], [.5, 2, 'm']); assert.equal(o.speed([c], 0, 1)[0].speed, undefined); });
test('captions: add, move, colour, empty', () => {
  let [l, k] = o.addText(L, 0, 'subs', 'z', 1, 2, 'white'); assert.deepEqual(l[0].subs[k], [11, 12, 'z', 'white']);
  l = o.setText(l, 0, 'subs', k, { b: 3, text: '' }); assert.equal(l[0].subs[k][1], 13);
  assert.equal(o.dropEmpty(l)[0].subs.length, 2); assert.equal(o.dropEmpty(L), L);
  [l] = o.addText(L, 1, 'pop', '예?'); assert.equal(o.texts(l[1])[0].text, '예?'); assert.equal(o.removeText(l, 1, 'pop', 0)[1].pop, undefined);
});
test('a place name changes over its whole run only', () => {
  const l = [{ ...A, tag: 'x' }, { ...B, tag: 'x' }, { ...C, tag: 'y' }]; assert.deepEqual(o.setRun(l, 1, 'tag', 'z').map(c => c.tag), ['z', 'z', 'y']);
  assert.deepEqual(o.setRun(L, 1, 'tag', 'z').map(c => c.tag), [undefined, 'z', undefined]);
});
test('nothing changes the original', () => { const s = JSON.stringify(L); o.split(L, 0, 1); o.setSound(L, 0, 0, 1, null); o.duplicate(L, 0); o.scaleMusic(L, 0, 3, 2, .6); assert.equal(JSON.stringify(L), s); });
test('the label colour goes with its title', () => {
  const c = [{ id: 'a', src: 's', in: 0, out: 4, title: 'T', subtitle: 'S', title_color: '0xff0000' }], [l, r] = o.split(c, 0, 2);
  assert.equal(l.title_color, '0xff0000'); assert.equal(r.title_color, undefined); assert.equal(o.removeText(c, 0, 'title', 0)[0].title_color, undefined);
});
