// node --test tests/delete.test.mjs : deleting videos, on made-up ones and with a trash of its own
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

test('all or nothing, everything of a video goes, the rest stays', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'trip-')), port = 21000 + (process.pid + 7) % 20000, base = `http://127.0.0.1:${port}`, at = (...p) => path.join(dir, ...p);
  for (const d of ['asks', 'history/1', 'history/2', 'samples', 'trash', 'trips']) mkdirSync(at(d), { recursive: true });
  const put = (f, d) => writeFileSync(at(f), JSON.stringify(d)), now = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 19);
  for (const id of ['1', '2', '3']) { put(`${id}.json`, { id, name: `a/b ${id}`, rev: 1, clips: [], log: [] }); for (const e of ['mp4', 'jpg', 'done.json']) put(`samples/${id}.${e}`, { rev: 1 }); }
  put('history/1/00001.json', {}); put('asks/1.json', [{ key: 'a', at: now, text: 't', end: now, summary: 's' }]); put('asks/3.json', [{ key: 'b', at: now, text: 't' }]);
  put('samples/index.json', [{ id: '1' }, { id: '2' }, { id: '3' }]); put('asks/new.json', [{ key: 't20190101a', at: now, text: 't', end: now, made: '1', films: ['1', '2'] }]);
  put('trips/2019.json', { year: 2019, trips: [{ id: '2019-01-01', films: [] }] });
  const app = spawn(process.execPath, [path.join(import.meta.dirname, '../server/index.mjs')], { env: { ...process.env, PORT: port, TRIP_PROJECTS: dir, TRIP_OUT: at('samples'), TRIP_TRASH: at('trash'), TRIP_LIBRARY: at('none') } });
  t.after(() => { app.kill(); rmSync(dir, { recursive: true }); }); await once(app.stdout, 'data');
  const del = async (ids, origin = base) => (await fetch(`${base}/api/projects/delete`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ ids }) })).status;
  for (const bad of [undefined, [], ['../1'], [1], ['1', '1'], ['new']]) assert.equal(await del(bad), 400);
  assert.equal(await del(['1'], 'http://evil.example'), 403);
  assert.equal(await del(['1', '9']), 404); assert.equal(await del(['1', '3']), 409); // 3 is being edited by Claude
  assert.ok(existsSync(at('1.json')) && existsSync(at('samples/1.mp4'))); assert.deepEqual(readdirSync(at('trash')), []);
  rmSync(at("trash"), { recursive: true }); assert.equal(await del(['1']), 404); // it could not be moved: everything is back
  assert.ok(existsSync(at('1.json')) && existsSync(at('history/1/00001.json')) && existsSync(at('samples/1.mp4')));
  mkdirSync(at('trash')); assert.equal(await del(['1']), 200);
  const gone = at('trash', 'gromedit 1 a b 1');
  for (const f of ['projects/1.json', 'projects/history/1/00001.json', 'projects/asks/1.json', 'web/data/samples/1.mp4', 'web/data/samples/1.jpg', 'web/data/samples/1.done.json']) assert.ok(existsSync(path.join(gone, f)), f);
  assert.ok(!existsSync(at('1.json')) && !existsSync(at('samples/1.mp4')) && !existsSync(at('history/1')));
  assert.deepEqual(JSON.parse(readFileSync(at('samples/index.json'))), [{ id: '2' }, { id: '3' }]);
  const root = path.join(import.meta.dirname, '..'), link = (...a) => execFileSync(path.join(root, '.venv/bin/python'), ['-m', 'gromedit.project', 'youtube', '2', ...a], { cwd: root, env: { ...process.env, TRIP_PROJECTS: dir, TRIP_OUT: at('samples') }, stdio: 'pipe' }), two = () => JSON.parse(readFileSync(at('2.json')));
  for (const u of ['https://youtu.be/lDEXPy_bdpo?si=x', 'https://www.youtube.com/watch?v=lDEXPy_bdpo&t=3', 'https://studio.youtube.com/video/lDEXPy_bdpo/edit', 'lDEXPy_bdpo']) { link(); assert.equal(two().youtube, undefined); link(u); assert.equal(two().youtube, 'lDEXPy_bdpo'); }
  const get = async u => (await fetch(base + u)).json();
  // the film is newer than YouTube once its edit has moved on from the uploaded file
  const newer = async () => (await get('/api/projects')).find(p => p.id === '2').newer, was = two();
  assert.equal(was.youtube_rev, 1); assert.equal(await newer(), false);
  writeFileSync(at('2.json'), JSON.stringify({ ...was, rev: 2 })); assert.equal(await newer(), true);
  link('lDEXPy_bdpo'); assert.equal(await newer(), true); /* the finished film is still the old edit */ writeFileSync(at('2.json'), JSON.stringify({ ...two(), youtube_rev: undefined })); assert.equal(await newer(), false); // linked before this was kept: not known
  writeFileSync(at('2.json'), JSON.stringify(was));
  assert.equal(two().rev, 1); assert.throws(() => link('https://example.com/a')); assert.equal(two().youtube, 'lDEXPy_bdpo');
  assert.deepEqual((await get('/api/projects')).map(p => [p.id, p.youtube]), [['2', 'lDEXPy_bdpo'], ['3', undefined]]); assert.deepEqual((await get('/api/trips')).years.find(y => y.year === 2019).trips[0].films, ['2']); assert.equal((await get('/api/queue/done')).length, 1);
});
