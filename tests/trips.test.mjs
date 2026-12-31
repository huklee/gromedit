// node --test tests/trips.test.mjs : finding trips, with a made-up list of photos
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

test('busy days, saving, taking out, looking again', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'trip-')), port = 21000 + process.pid % 20000, base = `http://127.0.0.1:${port}`, root = path.join(import.meta.dirname, '..');
  const items = [], shoot = (d, n, video = 0) => { for (let i = 0; i < n; i++) items.push(['x', new Date(`${d}T12:00:00`).toISOString(), video]); };
  for (let m = 1; m <= 9; m++) shoot(`2019-0${m}-05`, 3);
  shoot('2019-08-11', 40); shoot('2019-08-12', 2, 1); shoot('2019-08-13', 30); shoot('2018-12-31', 50); shoot('2019-01-01', 50); shoot('2019-12-31', 20); shoot('2020-01-01', 20);
  writeFileSync(path.join(dir, 'library.json'), JSON.stringify({ at: '2026-01-02T00:00:00Z', items }));
  const env = { ...process.env, PORT: port, TRIP_PROJECTS: dir, TRIP_OUT: path.join(dir, 'samples'), TRIP_LIBRARY: path.join(dir, 'library.json') };
  const py = (...a) => execFileSync(path.join(root, '.venv/bin/python'), ['-m', 'gromedit.trips', ...a], { cwd: root, env, encoding: 'utf8', stdio: 'pipe' });
  const lines = py('days', '2019').trim().split('\n').slice(1).map(l => l.split(' | ')[0]);
  assert.deepEqual(lines, ['2019-08-11 ~ 2019-08-13 (3 days) photos 70 videos 2', '2019-12-31 ~ 2020-01-01 (2 days) photos 40 videos 0']); // the one from 2018 belongs to 2018

  const app = spawn(process.execPath, [path.join(root, 'server/index.mjs')], { env }); t.after(() => { app.kill(); rmSync(dir, { recursive: true }); }); await once(app.stdout, 'data');
  const call = async body => { const r = await fetch(`${base}/api/trips`, body && { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  const year = async y => (await call())[1].years.find(x => x.year === y), save = rows => { writeFileSync(path.join(dir, 'in.json'), JSON.stringify(rows)); py('save', '2019', path.join(dir, 'in.json')); };
  assert.equal((await call())[1].partner, ''); writeFileSync(path.join(dir, 'google-partner.txt'), 'AF1QipZ\n'); assert.equal((await call())[1].partner, 'AF1QipZ');
  assert.deepEqual(await year(2020), { year: 2020, photos: 20, videos: 0, run: false });
  const trip = { title: '부산', place: '대한민국 부산', start: '2019-08-11', end: '2019-08-13', sure: true, note: '비행기', photo: 'AF1QipX', partner: ['AF1QipP'] };
  save([trip, { ...trip, title: '새해', start: '2019-12-31', end: '2020-01-01', sure: false }]);
  assert.deepEqual((await year(2019)).trips.map(t => [t.id, t.sure, t.out]), [['2019-08-11', true, false], ['2019-12-31', false, false]]);
  assert.equal((await year(2019)).trips[0].photo, 'AF1QipX'); assert.deepEqual((await year(2019)).trips[0].partner, ['AF1QipP']);
  const at = { ...trip, start: '2019-08-12', from: '2019-08-12T11:00', to: '2019-08-13T12:00' };
  save([at]); assert.deepEqual((await year(2019)).trips.map(t => [t.photos, t.videos, t.from]), [[31, 2, '2019-08-12T11:00']]); // 30 photos and 2 videos in those hours, 1 from the partner
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'trips/2019.items.json')))['2019-08-12'].length, 32);
  save([{ ...at, skip: ['x'] }]); assert.deepEqual((await year(2019)).trips.map(t => [t.photos, t.videos]), [[1, 0]]);
  assert.throws(() => save([{ ...at, to: '2019-08-14T12:00' }]));
  save([trip, { ...trip, title: '새해', start: '2019-12-31', end: '2020-01-01', sure: false }]);
  assert.equal((await call({ id: '2019-08-11', out: true }))[0], 200);
  assert.equal((await call({ id: '../x', out: true }))[0], 400); assert.equal((await call({ id: '2019-01-01', out: true }))[0], 404);
  save([{ ...trip, start: '2019-08-10' }]); assert.deepEqual((await year(2019)).trips.map(t => [t.id, t.out]), [['2019-08-10', true]]); // still out
  assert.throws(() => save([{ ...trip, start: '2018-08-11' }]));
  writeFileSync(path.join(dir, 'relay-thread.txt'), '');
  execFileSync('mkdir', ['-p', path.join(dir, 'asks')]); const now = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 19);
  writeFileSync(path.join(dir, 'asks/scan.json'), JSON.stringify([{ key: 'y2019abc', at: now, text: 't' }])); assert.equal((await year(2019)).run, true); assert.equal((await year(2020)).run, false);

  // a film of a trip: at work, then its number
  const asks = l => writeFileSync(path.join(dir, 'asks/new.json'), JSON.stringify(l)), film = async () => { const t = (await year(2019)).trips[0]; return [t.make, t.films]; };
  rmSync(path.join(dir, 'asks/scan.json')); assert.deepEqual(await film(), [false, []]);
  asks([{ key: 't20190810abc', at: now, text: 't' }]); assert.deepEqual(await film(), [true, []]);
  for (const id of ['32', '33', '34']) writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, name: id, rev: 1, clips: [], log: [] })); // the films of a trip, one and then two
  asks([{ key: 't20190810abc', at: now, text: 't', end: now, summary: 's', made: '32' }]); assert.deepEqual(await film(), [false, ['32']]);
  execFileSync(path.join(root, '.venv/bin/python'), ['-m', 'gromedit.project', 'done', 'new', 't20190810abc', 's', '33', '34'], { cwd: root, env }); assert.deepEqual(await film(), [false, ['33', '34']]);
});
