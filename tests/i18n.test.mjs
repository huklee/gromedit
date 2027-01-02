// node --test tests/i18n.test.mjs : every sentence of the pages, the requests and the server's answers has its Korean
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { readdirSync, readFileSync } from 'node:fs';
import i18n from '../web/js/i18n.js';
const root = path.join(import.meta.dirname, '..'), read = f => readFileSync(path.join(root, f), 'utf8'), KO = i18n.WORDS.ko, KOREAN = /[가-힣]/;
const code = ['web/js', 'server'].flatMap(d => readdirSync(path.join(root, d)).filter(f => f !== 'ko.js' && f !== 'i18n.js').map(f => `${d}/${f}`)).map(read).join('\n'), pages = ['web/index.html', 'web/editor.html', 'web/keep.html'].map(read);
const literals = new Set([...code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)].map(m => m[1] ?? m[2]));

test('nothing is left without its Korean, and no Korean is left over', () => {
  const said = [...code.matchAll(/\bT\((?:[^'"`(]*\? )?(?:'((?:[^'\\]|\\.)*)'|"([^"]*)")(?: : '((?:[^'\\]|\\.)*)')?/g)].flatMap(m => [m[1] ?? m[2], m[3]]).filter(Boolean);
  const refused = [...code.matchAll(/refuse\(\d+, \[?'([^']*)'/g)].map(m => m[1]), labels = [...code.matchAll(/(?:commit|draft)\('([^']*)'/g)].map(m => m[1]);
  const shown = pages.flatMap(p => [...p.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, '').matchAll(/>\s*([^<>]*[A-Za-z][^<>]*?)\s*<|(?:aria-label|placeholder)="([^"]*)"|name="description" content="([^"]*)"/g)].map(m => m[1] ?? m[2] ?? m[3])).filter(s => !['gromedit', 'AI'].includes(s));
  assert.ok(said.length > 300 && refused.length > 20 && shown.length > 90);
  assert.deepEqual([...new Set([...said, ...refused, ...labels, ...shown])].filter(s => !Object.hasOwn(KO, s)), []);
  const all = code + pages.join('\n');
  assert.deepEqual(Object.keys(KO).filter(s => !literals.has(s) && !all.includes(s) && s !== 'First edit'), []);
  assert.deepEqual([...pages, code].flatMap(s => s.split('\n')).filter(l => KOREAN.test(l) && !l.includes('주제:') && !l.includes('(알려|말해')), []);
});
test('what goes into a sentence goes into its Korean too', () => {
  const holes = s => [...new Set(s.match(/\{\d\}/g))].sort();
  for (const [e, k] of Object.entries(KO)) assert.deepEqual(holes(k), holes(e), e);
  assert.equal(i18n.tell('en', '{0} film{s}', 1), '1 film'); assert.equal(i18n.tell('en', '{0} film{s}', 2), '2 films'); assert.equal(i18n.tell('ko', '{0} film{s}', 2), '영상 2개');
  assert.equal(i18n.tell('en', '자막'), 'Caption'); assert.equal(i18n.tell('en', '되돌리기'), 'Undo'); assert.equal(i18n.tell(undefined, 'my own words'), 'my own words');
});
test('a request is written in one language, whatever the settings were saved in', () => {
  for (const lang of ['en', 'ko']) {
    const c = vm.createContext({ T: (s, ...a) => i18n.tell(lang, s, ...a), inEnglish: s => Object.keys(KO).find(e => KO[e] === s) ?? s });
    vm.runInContext(read('web/js/prompt.js') + `
      const old = plain({ episode: '나누기', parts: '4편', length: '4-6분', audio: '음악 중심', stop: '컷 목록에서 멈추고 확인받기', memo: '' }); globalThis.old = old;
      const trip1 = { id: '2019-08-11', title: 'Busan', place: 'Korea', start: '2019-08-11', end: '2019-08-13', from: '2019-08-11T08:00', to: '2019-08-13T20:00', photos: 5, videos: 2, note: 'x', partner: ['a'] };
      globalThis.out = [...SPLITS.map(([v]) => v), 'old'].flatMap(v => PLANS.map(p => buildPrompt('k', trip1, { ...DEFAULTS, ...p.set, plan: p.id, split: 'x', shorts: 'Add one 30s vertical film', organize: 'Only suggest an order', ...(v === 'old' ? old : { episode: v }) })))
        .concat(buildEdit({ id: '1', name: 'n', trip: 't' }, { at: '0:01', n: 2, id: 'c', file: 'f', say: 's' }, '', 'k'), uploadPrompt({ id: '1', name: 'n', trip: 't' }, 'Private', 'abc', 'k'), uploadPrompt({ id: '1', name: 'n', trip: 't' }, 'Public', '', 'k'), scanPrompt('2019', 'k'), keepPrompt('2019-08-11', 'k'), freePrompt('x', '3', 'k'));`, c);
    assert.equal(c.old.episode, 'Split'); assert.equal(c.old.parts, '4 films');
    for (const p of c.out) { assert.equal(KOREAN.test(p), lang === 'ko', p.slice(0, 200)); assert.doesNotMatch(p, /undefined|\{\d\}|\{s\}|\[object/); assert.match(p, /gromedit\.project done/); }
  }
});
