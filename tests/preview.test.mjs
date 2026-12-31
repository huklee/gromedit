// node --test tests/preview.test.mjs : the title and picture a messenger shows for the link of a film
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';

test('every film has its own link preview', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'og-')), out = path.join(dir, 'samples'), port = 22000 + process.pid % 20000, base = `http://127.0.0.1:${port}`; mkdirSync(out);
  const film = (id, name) => writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, name, trip: '2026 Busan', rev: 1, clips: [], log: [] }));
  film('1', 'A "big" <b>day</b> & $& more'); film('2', 'Not made yet'); writeFileSync(path.join(out, '1.jpg'), 'x'); writeFileSync(path.join(out, 'index.json'), JSON.stringify([{ id: '1', seconds: 119.8, version: 7 }]));
  const app = spawn(process.execPath, [path.join(import.meta.dirname, '../server/index.mjs')], { env: { ...process.env, PORT: port, TRIP_PROJECTS: dir, TRIP_OUT: out } }); t.after(() => { app.kill(); rmSync(dir, { recursive: true }); }); await once(app.stdout, 'data');
  const get = async (q, headers = {}) => { const r = await fetch(`${base}/editor.html${q}`, { headers }); assert.equal(r.status, 200); return r.text(); }, tag = (h, k) => new RegExp(`(?:property|name)="${k}" content="([^"]*)"`).exec(h)?.[1];
  const one = await get('?v=1&full=1&t=9.0', { 'x-forwarded-proto': 'https' });
  assert.equal(tag(one, 'og:title'), 'A &#34;big&#34; &#60;b&#62;day&#60;/b&#62; &#38; $&#38; more'); assert.equal(tag(one, 'og:description'), '2026 Busan · 2:00');
  assert.equal(tag(one, 'og:image'), `https://127.0.0.1:${port}/data/samples/1.jpg?v=7`); assert.match(one, /<\/html>|<\/body>/);
  assert.equal(await get('?v=1', { 'accept-encoding': 'identity' }), await get('?v=1', { 'accept-encoding': 'gzip' }));
  const two = await get('?v=2'); assert.equal(tag(two, 'og:title'), 'Not made yet'); assert.equal(tag(two, 'og:image'), undefined);
  for (const q of ['', '?v=99', '?v=../1']) assert.match(await get(q), /<title>gromedit<\/title>/);
  for (const page of ['/', '/editor.html?v=1']) { // the picture an iPhone puts on its home screen
    const icon = /rel="apple-touch-icon" href="([^"]+)"/.exec(await (await fetch(base + page)).text())[1], r = await fetch(new URL(icon, base + page));
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.ok((await r.arrayBuffer()).byteLength > 1000);
  }
});
