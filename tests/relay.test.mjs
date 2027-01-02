// node --test tests/relay.test.mjs : the server against a stand-in relay that refuses browsers like the real one
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

test('a request goes to the saved thread, and every failure says why', async t => {
  let answer = [200, '{"ok":true}'], got = null, chat = { state: 'working', perms: 0 };
  const stub = http.createServer(async (q, s) => {
    if (q.method === 'GET') return s.end(JSON.stringify(q.url === '/api/projects' ? [{ id: 'other' }, { id: 'proj' }] : q.url.endsWith('=proj') ? [{ id: 'ab-12', ...chat }] : []));
    let b = ''; for await (const x of q) b += x;
    if (q.headers.origin || q.headers['sec-fetch-site']) return s.writeHead(403).end('browser');
    got = JSON.parse(b); s.writeHead(answer[0]).end(answer[1]);
  }).listen(0, '127.0.0.1');
  await once(stub, 'listening');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'trip-')), port = 20000 + process.pid % 20000, base = `http://127.0.0.1:${port}`;
  const app = spawn(process.execPath, [path.join(import.meta.dirname, '../server/index.mjs')], { env: { ...process.env, PORT: port, TRIP_PROJECTS: dir, HOME: dir, TRIP_BRIDGE: `http://127.0.0.1:${stub.address().port}`, TRIP_RELAY: `http://127.0.0.1:${stub.address().port}/relay` } });
  t.after(() => { app.kill(); stub.close(); rmSync(dir, { recursive: true }); });
  await once(app.stdout, 'data');
  const call = async (p, method, body, origin = base) => { const r = await fetch(`${base}/api/${p}`, { method, headers: { origin, 'content-type': 'application/json' }, body: method === "GET" ? undefined : JSON.stringify(body) }); return [r.status, await r.json()]; };
  const send = () => call('relay', 'POST', { text: '고쳐줘' });

  assert.equal((await send())[0], 428);
  assert.equal((await call('settings', 'PUT', { thread: 'a b' }))[0], 400);
  assert.deepEqual(await call('settings', 'PUT', { thread: ' https://host:8001/#proj:ab-12 ' }), [200, { thread: 'ab-12' }]);
  assert.deepEqual(await call('settings', 'GET'), [200, { thread: 'ab-12' }]);
  assert.equal((await call('relay', 'POST', { text: 'x' }, 'https://evil.example'))[0], 403);
  assert.equal((await call('relay', 'POST', { text: ' ' }))[0], 400);
  assert.equal(got, null);
  assert.equal((await send())[0], 200); assert.deepEqual(got, { id: 'ab-12', text: '고쳐줘' });

  // a request about a video: running, then finished by gromedit/project.py, then seen
  writeFileSync(path.join(dir, '7.json'), JSON.stringify({ id: '7', name: 'n', rev: 1, clips: [], log: [{ rev: 1, at: '2026-01-01T00:00:00', by: 'claude', what: '첫 편집본' }, { rev: 1, at: '2026-01-02T00:00:00', by: 'web', what: '직접' }] }));
  const ask = { id: '7', key: 'k1', text: '짧게' }, state = async () => (await call('projects/7/state', 'GET'))[1].ai;
  assert.equal((await call('relay', 'POST', { text: 'x', ask: { ...ask, id: '../7' } }))[0], 400);
  assert.equal((await call('relay', 'POST', { text: 'x', ask: { ...ask, id: '8' } }))[0], 404);
  assert.deepEqual((await call('relay', 'POST', { text: 'x', ask }))[1], { ok: true, run: 1, unseen: 0 });
  execFileSync(path.join(import.meta.dirname, '../.venv/bin/python'), ['-m', 'gromedit.project', 'done', '7', 'k1', '반으로 줄임'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, TRIP_PROJECTS: dir } });
  assert.deepEqual(await state(), { run: 0, unseen: 1 });
  assert.equal((await call('projects/7/changes', 'GET'))[1].asks[0].summary, '반으로 줄임');
  assert.deepEqual((await call('projects', 'GET'))[1][0].ai, { run: 0, unseen: 1 });
  await call('projects/7/seen', 'POST', {}); assert.deepEqual(await state(), { run: 0, unseen: 0 });


  // the queue: in order over all videos, one at work, moved to done when finished
  const queue = async () => (await call('queue', 'GET'))[1].open.map(a => [a.id, a.key, a.working]), wait = () => new Promise(r => setTimeout(r, 1100)); // times are whole seconds
  await call('relay', 'POST', { text: 'x', ask: { id: 'new', key: 'k2', text: '새로' } }); await wait();
  await call('relay', 'POST', { text: 'x', ask: { ...ask, key: 'k3' } });
  assert.deepEqual(await queue(), [['new', 'k2', true], ['7', 'k3', false]]);
  execFileSync(path.join(import.meta.dirname, '../.venv/bin/python'), ['-m', 'gromedit.project', 'done', 'new', 'k2', '만듦', '7'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, TRIP_PROJECTS: dir } });
  assert.deepEqual(await queue(), [['7', 'k3', true]]);
  const ended = async () => (await call('queue/done', 'GET'))[1].map(a => [a.id, a.name, a.summary]);
  assert.deepEqual(await ended(), [['7', 'n', '만듦'], ['7', 'n', '반으로 줄임'], ['7', 'n', '첫 편집본']]); // a new video opens as the one that was made
  // a later one finished first: the older one was skipped, so it no longer counts as being worked on
  await wait(); await call('relay', 'POST', { text: 'x', ask: { ...ask, key: 'k4' } });
  execFileSync(path.join(import.meta.dirname, '../.venv/bin/python'), ['-m', 'gromedit.project', 'done', '7', 'k4', '끝'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, TRIP_PROJECTS: dir } });
  assert.deepEqual((await call('queue', 'GET'))[1].open.map(a => [a.key, a.late, a.working]), [['k3', true, false]]);
  await call('relay', 'POST', { text: 'x', ask: { ...ask, key: 'k5' } }); assert.deepEqual(await queue(), [['7', 'k5', true], ['7', 'k3', false]]); // the one at work is on top
  assert.deepEqual((await call('queue', 'POST', { id: '7', key: 'k3' }))[1].open.map(a => a.key), ['k5']);
  assert.deepEqual((await ended()).map(a => a[2]), ['끝', '만듦', '반으로 줄임', '첫 편집본']); // one that was given up is not done
  writeFileSync(path.join(dir, 'asks/9.json'), '[{"key":"z","at":"2026-01-01T00:00:00","text":"t"}]'); assert.equal((await call('queue', 'GET'))[0], 200); // its video was deleted
  assert.equal((await call('queue', 'POST', { id: '../7', key: 'k3' }))[0], 400);

  // time taken: from sending, or from the end of the one before
  const row = (key, at, end) => ({ key, at: `2026-01-03T00:${at}`, end: `2026-01-03T00:${end}`, text: key, summary: key });
  writeFileSync(path.join(dir, 'asks/7.json'), JSON.stringify([row('a', '00:00', '02:00'), row('b', '01:00', '02:30'), row('c', '10:00', '11:05')])); rmSync(path.join(dir, 'asks/new.json'));
  assert.deepEqual((await call('queue/done', 'GET'))[1].map(a => [a.summary, a.took]), [['c', 65], ['b', 30], ['a', 120], ['첫 편집본', undefined]]);

  // anything typed in the queue: opens the video that was changed, or none
  const py = (...a) => execFileSync(path.join(import.meta.dirname, '../.venv/bin/python'), ['-m', 'gromedit.project', 'done', ...a], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, TRIP_PROJECTS: dir }, stdio: 'pipe' });
  for (const key of ['f1', 'f2']) assert.equal((await call('relay', 'POST', { text: 'x', ask: { id: 'free', key, text: '아무거나' } }))[0], 200);
  assert.deepEqual((await call('queue', 'GET'))[1].open.map(a => [a.id, a.name]).slice(0, 2), [['free', 'Free request'], ['free', 'Free request']]);
  py('free', 'f1', '답'); py('free', 'f2', '고침', '7');
  assert.deepEqual((await call('queue/done', 'GET'))[1].slice(0, 2).map(a => [a.id, a.summary]).sort(), [['7', '고침'], ['free', '답']]);

  // Claude waits for the user: a prompt, or a turn that ended with a question
  await call('relay', 'POST', { text: 'x', ask: { ...ask, key: 'w1' } }); await call('relay', 'POST', { text: 'x', ask: { ...ask, key: 'w2' } });
  const waits = async () => (await call('queue', 'GET'))[1].open.filter(a => a.key[0] === 'w').map(a => a.wait && [a.wait.for, a.wait.text]), log = path.join(dir, '.claude/projects/proj/ab-12.jsonl');
  const says = (...l) => writeFileSync(log, l.map(([type, text]) => JSON.stringify({ type, message: { content: [{ type: 'text', text }] } })).join('\n') + '\n' + JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x' }] } }) + '\n');
  mkdirSync(path.dirname(log), { recursive: true }); says(['assistant', '다 했어요.\n\n**공개할까요?**']);
  assert.deepEqual(await waits(), [undefined, undefined]);
  chat = { state: 'waiting', perms: 1 }; assert.deepEqual(await waits(), [['approval', undefined], undefined]);
  chat = { state: 'waiting', perms: 1, skip: true }; assert.deepEqual(await waits(), [['answer', undefined], undefined]);
  chat = { state: 'idle', perms: 0 }; assert.deepEqual(await waits(), [['answer', '공개할까요?'], undefined]);
  says(['assistant', '"merge"라고 하시면 올릴게요.']); assert.equal((await waits())[0]?.[0], 'answer'); says(['assistant', '자막 "봤어?"는 그대로 뒀어요.']); assert.deepEqual(await waits(), [undefined, undefined]);
  says(['assistant', '공개할까요?'], ['user', '응']); assert.deepEqual(await waits(), [undefined, undefined]);
  says(['assistant', '만드는 중이에요. 끝나면 알려줄게요.\nhttp://x/editor.html?v=7']); assert.deepEqual(await waits(), [undefined, undefined]);
  // hours without an answer: still waiting for the user, not late
  const old = path.join(dir, 'asks/7.json'), l = JSON.parse(readFileSync(old)), at = new Date(Date.now() - 3 * 36e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 19);
  writeFileSync(old, JSON.stringify([...l.filter(a => a.end).map(a => ({ ...a, at: '2026-01-01T00:00:00', end: '2026-01-01T00:00:01' })), { key: 'w1', at, text: 't' }])); rmSync(path.join(dir, 'asks/free.json'));
  const first = async () => { const a = (await call('queue', 'GET'))[1].open.find(a => a.key === 'w1'); return [a.late, a.working, a.wait?.for]; };
  assert.deepEqual(await first(), [true, false, undefined]); says(['assistant', '올릴까요?']); assert.deepEqual(await first(), [false, true, 'answer']);
  writeFileSync(old, JSON.stringify([{ key: 'w1', at, text: 't' }, row('later', '00:00', '00:01')].map(a => a.key === 'later' ? { ...a, at: at.slice(0, 11) + '23:59:59', end: at.slice(0, 11) + '23:59:59' } : a))); assert.deepEqual(await first(), [false, true, 'answer']); // a later one was finished first

  answer = [404, 'unknown thread']; assert.match((await send())[1].error, /thread was not found/);
  answer = [404, '404 page not found']; assert.match((await send())[1].error, /has no relay/);
  stub.closeAllConnections(); stub.close(); assert.match((await send())[1].error, /Could not reach/);
});
