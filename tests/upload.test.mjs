// node --test tests/upload.test.mjs : photos and videos from the browser land in one folder, and nowhere else
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';

test('upload: names, folders, refusals', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'trip-')), port = 41000 + process.pid % 20000, base = `http://127.0.0.1:${port}`;
  const app = spawn(process.execPath, [path.join(import.meta.dirname, '../server/index.mjs')], { env: { ...process.env, PORT: port, TRIP_PROJECTS: dir, TRIP_UPLOADS: path.join(dir, 'up') } });
  t.after(() => { app.kill(); rmSync(dir, { recursive: true }); });
  await once(app.stdout, 'data');
  const say = async r => [r.status, await r.json()];
  const make = async (body, origin = base) => say(await fetch(`${base}/api/uploads`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  const put = async (d, name, body = 'abc', origin = base) => say(await fetch(`${base}/api/uploads/${encodeURIComponent(d)}/${encodeURIComponent(name)}`, { method: 'PUT', headers: { origin, 'content-type': 'application/octet-stream', 'x-modified': '1700000000000' }, body }));
  const files = d => readdirSync(path.join(dir, 'up', d)).sort();

  assert.equal((await make({ name: '2026 부산' }))[1].dir, '2026 부산');
  assert.equal((await make({ name: '2026 부산' }))[1].dir, '2026 부산 2'); // never into a folder that is there
  assert.match((await make({}))[1].dir, /^\d{4}-\d\d-\d\d upload$/);
  assert.equal((await make({ name: '../../a"$(x)`' }))[1].path, path.join(dir, 'up', 'a (x)'));
  assert.deepEqual(await put('2026 부산', 'image.jpg'), [200, { name: 'image.jpg' }]);
  assert.deepEqual(await put('2026 부산', 'image.jpg', 'xyz'), [200, { name: 'image 2.jpg' }]); // phones call every photo the same
  assert.equal(readFileSync(path.join(dir, 'up/2026 부산/image.jpg'), 'utf8'), 'abc');
  assert.equal(statSync(path.join(dir, 'up/2026 부산/image.jpg')).mtimeMs, 1700000000000);
  assert.equal((await put('2026 부산', 'a.gif'))[0], 415);
  assert.equal((await put('2026 부산', 'broken.heic'))[0], 415);
  assert.equal((await put('2026 부산', 'b.mp4', 'abc', 'https://evil.example'))[0], 403);
  assert.equal((await put('없는 여행', 'b.mp4'))[0], 404);
  for (const bad of ['..', '../2026 부산', '.']) assert.notEqual((await put(bad, 'b.mp4'))[0], 200);
  assert.deepEqual(files('2026 부산'), ['image 2.jpg', 'image.jpg']); // nothing half done stays
  assert.equal((await make({ dir: '2026 부산', name: '부산 여행' }))[1].dir, '부산 여행'); assert.equal(files('부산 여행').length, 2);
  assert.equal((await make({ dir: '../up', name: 'x' }))[0], 404);
});
test('songs: refusals leave nothing behind', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'song-')), port = 23000 + process.pid % 18000, base = `http://127.0.0.1:${port}`;
  const app = spawn(process.execPath, [path.join(import.meta.dirname, '../server/index.mjs')], { env: { ...process.env, PORT: port, TRIP_PROJECTS: dir, TRIP_MUSIC: path.join(dir, 'music') } });
  t.after(() => { app.kill(); rmSync(dir, { recursive: true }); }); await once(app.stdout, 'data');
  const put = async (name, origin = base) => (await fetch(`${base}/api/music/${encodeURIComponent(name)}`, { method: 'PUT', headers: { origin, 'content-type': 'application/octet-stream' }, body: 'not a song' })).status;
  assert.equal(await put('a.jpg'), 415); assert.equal(await put('a.mp3', 'https://evil.example'), 403); assert.equal(await put('../a.mp3'), 415); assert.equal(await put('b.mp3'), 415); // the last one is only called a song
  assert.deepEqual(readdirSync(path.join(dir, 'music')), []);
});
