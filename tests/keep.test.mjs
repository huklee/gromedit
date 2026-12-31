// node --test tests/keep.test.mjs : choosing what stays of a trip, with made-up photos
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';

test('pictures, suggestion, choices and the warning', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'keep-')), port = 21000 + (process.pid + 7) % 20000, base = `http://127.0.0.1:${port}`, root = path.join(import.meta.dirname, '..'), at = (...p) => path.join(dir, ...p);
  const put = (f, d) => writeFileSync(at(f), JSON.stringify(d)), env = { ...process.env, PORT: port, TRIP_PROJECTS: dir, TRIP_OUT: at('data/samples'), TRIP_LIBRARY: at('library.json'), TRIP_FILES: at('files') };
  for (const d of ['trips', 'asks', 'data/samples', 'files/a trip']) mkdirSync(at(d), { recursive: true });
  // twelve photos on the first day, the last two in the same second; one on the second day that was never downloaded
  const items = Array.from({ length: 12 }, (_, i) => [`p${i}`, `2019-08-11T12:00:${String(Math.min(i, 10)).padStart(2, '0')}+09:00`, 0]).concat([['q0', '2019-08-12T09:00:00+09:00', 0]]);
  put('trips/2019.items.json', { '2019-08-11': items });
  put('trips/2019.json', { year: 2019, at: '2026-01-01', trips: [{ id: '2019-08-11', title: 'Busan', start: '2019-08-11', end: '2019-08-12', films: ['32'], partner: ['x'], out: false }] });
  put('32.json', { id: '32', name: 'A film', rev: 3, clips: [], log: [] }); put('33.json', { id: '33', name: 'Another', rev: 1, clips: [], log: [] });
  const python = path.join(root, '.venv/bin/python'), py = (...a) => execFileSync(python, ['-m', 'gromedit.keep', ...a], { cwd: root, env, encoding: 'utf8', stdio: 'pipe' });
  execFileSync(python, ['-c', 'import sys\nfrom PIL import Image\nfor n in range(12): Image.new("RGB", (60, 80), (n * 20, 0, 0)).save(f"{sys.argv[1]}/20190811_1200{min(n, 10):02}_{n:04}.jpg", quality=95)', at('files/a trip')]);
  const save = picks => { put('in.json', picks); return py('save', '2019-08-11', at('in.json')); }, ten = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i, `why ${i}`]));

  assert.match(py('prepare', '2019-08-11'), /2019-08-11: 12 ready, 0 missing\n2019-08-12: 0 ready, 1 missing/);
  assert.deepEqual(JSON.parse(readFileSync(at('data/keep/sheets/2019-08-11/missing.json'))), { '2019-08-12': ['q0'] });
  assert.equal(readdirSync(at('data/keep')).filter(f => f.endsWith('s.jpg')).length, 12);
  assert.notDeepEqual(readFileSync(at('data/keep/p10.jpg')), readFileSync(at('data/keep/p11.jpg'))); // the same second, told apart by their number
  assert.throws(() => save({ '2019-08-11': { ...ten, 10: 'one too many' } }), /at most 10 photos/);
  assert.throws(() => save({ '2019-08-12': {} }), /nobody has seen/); // or it would all count as going
  assert.throws(() => save({ '2019-08-11': { 12: 'of another day' } }), /not a photo of that day/);
  assert.throws(() => py('prepare', '2019-09-01'), /no list of photos/);
  save({ '2019-08-11': ten });

  const app = spawn(process.execPath, [path.join(root, 'server/index.mjs')], { env }); t.after(() => { app.kill(); rmSync(dir, { recursive: true }); }); await once(app.stdout, 'data');
  const call = async (id, body) => { const r = await fetch(`${base}/api/keep/${id}`, body && { method: 'PUT', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return [r.status, await r.json()]; }, kept = async () => (await call('2019-08-11'))[1].items.map(x => x.keep);
  const [code, d] = await call('32'); assert.equal(code, 200); assert.equal(d.id, '2019-08-11'); assert.equal(d.partner, 1); // from the film to its trip
  assert.deepEqual(d.items.map(x => x.keep), [...Array(10).fill(true), false, false, null]); assert.equal(d.items[0].why, 'why 0'); assert.deepEqual([d.items[0].pic, d.items[12].pic], [true, false]);
  assert.equal((await call('33'))[0], 404); assert.equal((await call('33'))[1].find, true); assert.equal((await call('99'))[0], 404); assert.equal((await call('..%2f32'))[0], 404);

  // the first look makes the pictures; what is not on this Mac is not waited for
  assert.equal(d.load, undefined); assert.equal(d.items[12].gone, true);
  rmSync(at('data/keep'), { recursive: true }); let l = (await call('32'))[1]; assert.equal(l.load, true); assert.equal(l.items[0].pic, false);
  for (let i = 0; l.load && i < 100; i++) { await new Promise(r => setTimeout(r, 100)); l = (await call('32'))[1]; }
  assert.deepEqual([l.load, l.fail, l.items.filter(x => x.pic).length, l.items[12].gone], [undefined, undefined, 12, true]);
  const good = at('good'); renameSync(at('data/keep'), good); writeFileSync(at('data/keep'), ''); l = (await call('32'))[1];
  for (let i = 0; l.load && i < 100; i++) { await new Promise(r => setTimeout(r, 100)); l = (await call('32'))[1]; }
  assert.equal(l.fail, true); rmSync(at('data/keep')); renameSync(good, at('data/keep')); // it says so instead of loading for ever

  // more than the suggestion, also on a day without one; the next suggestion leaves the choices alone
  assert.equal((await call('2019-08-11', { id: 'p10', keep: true }))[0], 200); await call('2019-08-11', { id: 'p0', keep: false }); await call('2019-08-11', { id: 'q0', keep: true });
  assert.deepEqual(await kept(), [false, ...Array(10).fill(true), false, true]);
  save({ '2019-08-11': ten }); assert.deepEqual(await kept(), [false, ...Array(10).fill(true), false, true]);
  await call('2019-08-11', { day: '2019-08-11' }); assert.deepEqual(await kept(), [...Array(10).fill(true), false, false, true]); // that day only
  for (const bad of [{ id: 'zz', keep: true }, { id: 'p1' }, { id: 'p1', keep: 1 }, { day: '2019-08' }, { day: '2019-08-20' }, {}]) assert.equal((await call('2019-08-11', bad))[0], 400, JSON.stringify(bad));
  assert.equal((await call('2019-08-20', { id: 'p1', keep: true }))[0], 400); assert.equal((await call('32', { id: 'p1', keep: true }))[0], 404);

  // the film: not there, there, changed after it was made, and its file gone
  const made = async () => (await call('32'))[1].films.map(f => f.made); assert.deepEqual(await made(), ['none']);
  put('data/samples/32.done.json', { rev: 3 }); assert.deepEqual(await made(), ['none']); put('data/samples/32.mp4', ''); assert.deepEqual(await made(), ['yes']);
  put('32.json', { id: '32', name: 'A film', rev: 4, clips: [], log: [] }); assert.deepEqual(await made(), ['old']);
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 19); assert.equal((await call('32'))[1].run, false);
  put('asks/free.json', [{ key: 'k20190811abc', at: now, text: 't' }]); assert.equal((await call('32'))[1].run, true);
});
