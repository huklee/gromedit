// node --test tests/bin.test.mjs : moving what was confirmed to the bin of Google Photos, with made-up photos and a stand-in for the browser
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

test('only what was confirmed, one first, and done only when the bin shows it', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'bin-')), port = 61000 + process.pid % 1000, base = `http://127.0.0.1:${port}`, root = path.join(import.meta.dirname, '..'), at = (...p) => path.join(dir, ...p), T = '2019-08-11';
  const put = (f, d) => writeFileSync(at(f), JSON.stringify(d)), get = f => JSON.parse(readFileSync(at(f)));
  for (const d of ['trips/keep', 'asks', 'data/samples', `data/keep/sheets/${T}`]) mkdirSync(at(d), { recursive: true });
  // a0-a99 on the first day (a0, a1 stay), b0-b4 on the second (b0 stays), c0 on a day without a suggestion
  const items = [...Array.from({ length: 100 }, (_, i) => [`a${i}`, `2019-08-11T12:00:00+09:00`, 0]), ...Array.from({ length: 5 }, (_, i) => [`b${i}`, `2019-08-12T12:00:00+09:00`, 0]), ['c0', '2019-08-13T12:00:00+09:00', 0]], all = items.map(x => x[0]);
  put('trips/2019.items.json', { [T]: items }); put('trips/2019.json', { year: 2019, at: '2026-01-01', trips: [{ id: T, title: 'Busan', start: T, end: '2019-08-13', films: ['32', '33'], partner: [], out: false }] });
  put(`data/keep/sheets/${T}/missing.json`, { [T]: all }); put(`trips/keep/${T}.json`, { picks: { [T]: { a0: 'x', a1: 'y' }, '2019-08-12': { b0: 'z' } }, keep: {} });
  put('32.json', { id: '32', name: 'A', rev: 1, clips: [], log: [], youtube: 'yt32' }); put('33.json', { id: '33', name: 'B', rev: 1, clips: [], log: [], youtube: 'yt33' });
  const fake = more => put('photos.json', { photos: [...all, 'other'], bin: [], steps: [], ...more }), env = { ...process.env, PORT: port, TRIP_PROJECTS: dir, TRIP_OUT: at('data/samples'), TRIP_LIBRARY: at('library.json'), TRIP_ASIDE: path.join(root, 'tests/fake/aside.mjs'), FAKE_PHOTOS: at('photos.json') };
  const app = spawn(process.execPath, [path.join(root, 'server/index.mjs')], { env }); t.after(() => { app.kill(); rmSync(dir, { recursive: true }); }); await once(app.stdout, 'data');
  const call = async (method, body) => { const r = await fetch(`${base}/api/keep/${T}`, method && { method, headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  const end = async () => { for (let i = 0; i < 150; i++) { const [, d] = await call(); if (!d.bin.run) return d; await new Promise(r => setTimeout(r, 100)); } assert.fail('it did not end'); };
  const A = all.slice(2, 100), of = (d, id) => d.items.find(x => x.id === id);

  // nothing that stays, was not chosen or is unknown, and nothing without a list
  fake(); for (const ids of [['a0'], ['a2', 'b0'], ['c0'], ['zz'], ['a2', 'a2'], []]) assert.equal((await call('POST', { ids }))[0], 409, ids.join());
  assert.equal((await call('POST', {}))[0], 404); assert.equal((await call('DELETE', {}))[0], 404); assert.equal((await call())[1].bin, null); assert.deepEqual(get('photos.json').steps, []);

  // not before every film is on YouTube, and YouTube is done with it
  put('33.json', { id: '33', name: 'B', rev: 1, clips: [], log: [] }); let no = await call('POST', { ids: A }); assert.equal(no[0], 409); assert.match(no[1].error, /YouTube/); assert.deepEqual(get('photos.json').steps, []);
  put('33.json', { id: '33', name: 'B', rev: 1, clips: [], log: [], youtube: 'yt33' }); fake({ height: 360 }); assert.equal((await call('POST', { ids: A }))[0], 200); assert.equal((await end()).bin.error, 'youtube'); assert.deepEqual(get('photos.json').steps.map(x => x[0]), ['film']);

  // one first, then the rest of the day in parts; another day is left alone
  fake({ slow: 150 }); assert.equal((await call('POST', { ids: A }))[0], 200);
  assert.equal((await call('POST', { ids: ['b1'] }))[0], 409); assert.equal((await call('PUT', { id: 'a99', keep: true }))[0], 409); // one at a time, and what was sent is fixed
  let d = await end(), p = get('photos.json'); assert.deepEqual(d.bin, { run: false, done: 98, total: 98, left: 0, error: '' });
  assert.deepEqual(p.steps.filter(x => x[0] === 'move').map(x => x[1]), [1, 80, 17]); assert.deepEqual([...p.bin].sort(), [...A].sort()); assert.deepEqual(p.photos, ['a0', 'a1', 'b0', 'b1', 'b2', 'b3', 'b4', 'c0', 'other']);
  assert.equal(of(d, 'a2').bin, true); assert.equal((await call('PUT', { id: 'a2', keep: true }))[0], 409); await call('PUT', { day: T }); assert.equal((await call('POST', { ids: ['a2'] }))[0], 409);

  // it stops at trouble and goes on from there; what Google does not show is told
  const B = ['b1', 'b2', 'b3', 'b4']; fake({ trouble: 'dialog' }); await call('POST', { ids: B }); d = await end();
  assert.deepEqual(d.bin, { run: false, done: 1, total: 4, left: 0, error: 'dialog' }); assert.equal(get('photos.json').bin.length, 1); assert.equal(of(d, 'b2').bin, false);
  p = get('photos.json'); put('photos.json', { ...p, trouble: '', photos: p.photos.filter(x => x !== 'b4') }); await call('POST', { ids: B.slice(1) }); d = await end(); assert.deepEqual(d.bin, { run: false, done: 2, total: 3, left: 1, error: '' });

  // taken but not in the bin: it ends at once. And the user can stop it
  put(`trips/keep/${T}.bin.json`, { want: [], done: {}, left: [] }); fake({ lose: true }); await call('POST', { ids: A }); d = await end(); assert.equal(d.bin.error, 'bin'); assert.equal(d.bin.done, 0); assert.equal(get('photos.json').photos.length, all.length);
  put(`trips/keep/${T}.bin.json`, { want: [], done: {}, left: [] }); fake({ slow: 300 }); await call('POST', { ids: A }); assert.equal((await call('DELETE', {}))[0], 200); d = await end(); assert.equal(d.bin.error, 'stop'); assert.ok(d.bin.done < 98);
});
