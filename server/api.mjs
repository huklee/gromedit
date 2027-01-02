// Every address under /api/ and what answers it.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { PROJECTS } from './config.mjs';
import { remove, save } from './films.mjs';
import { choose, clear, halt, look } from './keep.mjs';
import { exported, file, past, versions } from './projects.mjs';
import { relay, setThread, thread } from './relay.mjs';
import { current, render, stop } from './render.mjs';
import { ai, asks, edit, finished, waiting } from './requests.mjs';
import { takeOut, trips } from './trips.mjs';
import { folder, song, upload } from './uploads.mjs';
import { read, refuse, stamp } from './util.mjs';

async function bodyOf(req) {
  let body = '';
  for await (const b of req.setEncoding('utf8')) if ((body += b).length > 3e6) throw refuse(413, 'That is too large');
  try { return JSON.parse(body); } catch { throw refuse(400, 'The content cannot be read'); }
}

export async function api(req, url) {
  const [, , kind, id, what, rev] = url.split('/');
  if (kind === 'job') {
    if (req.method === 'DELETE') stop();
    return current() || {};
  }
  if (kind === 'uploads') { if (req.method === 'POST') return folder(await bodyOf(req)); if (req.method === 'PUT') return upload(req, id, what); }
  if (kind === 'music' && req.method === 'PUT') return song(req, id);
  if (kind === 'trips') { if (req.method === 'POST') await takeOut(await bodyOf(req)); return trips(); }
  if (kind === 'keep' && id) return req.method === 'PUT' ? choose(id, await bodyOf(req)) : req.method === 'POST' ? clear(id, await bodyOf(req)) : req.method === 'DELETE' ? halt(id) : look(id);
  if (kind === 'settings') return req.method === 'PUT' ? setThread((await bodyOf(req))?.thread) : { thread: await thread() };
  if (kind === 'relay' && req.method === 'POST') { const b = await bodyOf(req); return relay(b?.text, b?.ask); }
  if (kind === 'queue' && id === 'done') return finished();
  if (kind === 'queue') {
    if (req.method === 'POST') { // give up waiting for one that never answered
      const b = await bodyOf(req);
      if (!/^(\d{1,4}|new|free|scan)$/.test(b?.id) || typeof b.key !== 'string') throw refuse(400, 'There is no such request');
      await edit(b.id, l => l.forEach(a => { if (a.key === b.key && !a.end) Object.assign(a, { end: stamp(Date.now()), summary: 'Removed from the queue without an answer', seen: true, gone: true }); }));
    }
    return waiting();
  }
  if (kind !== 'projects') throw refuse(404, 'There is no such address');
  if (!id) return Promise.all((await fs.readdir(PROJECTS).catch(() => [])).filter(f => /^\d+\.json$/.test(f)).map(async f => { const p = await read(path.join(PROJECTS, f)), { id, name, rev, saved, youtube } = p, l = await asks(id, p); return { id, name, rev, saved, youtube, exported: await exported(id), ai: ai(l) }; }));
  if (id === 'delete' && req.method === 'POST') return remove(await bodyOf(req));
  if (!/^\d{1,4}$/.test(id)) throw refuse(404, 'There is no such film');
  if (what === 'render' && req.method === 'POST') { await fs.access(file(id)); return render(id); }
  if (what === 'state') { const p = await read(file(id)); return { rev: p.rev, exported: await exported(id), job: current(), ai: ai(await asks(id, p)) }; }
  if (what === 'changes') { const p = await read(file(id)); return { asks: await asks(id, p), log: p.log || [] }; }
  if (what === 'seen' && req.method === 'POST') return edit(id, l => l.forEach(a => { if (a.end) a.seen = true; }));
  if (what === 'history' && /^\d{1,9}$/.test(rev || '')) return { clips: (await read(path.join(past(id), `${rev.padStart(5, '0')}.json`))).clips };
  if (what === 'history') return Promise.all((await versions(id)).reverse().map(async f => { const p = await read(path.join(past(id), f)); return { rev: p.rev, saved: p.saved, cuts: p.clips.length, by: p.log?.at(-1)?.by, what: p.log?.at(-1)?.what }; }));
  if (what) throw refuse(404, 'There is no such address');
  if (req.method === 'PUT') return save(id, await bodyOf(req));
  return { ...await read(file(id)), exported: await exported(id) };
}
