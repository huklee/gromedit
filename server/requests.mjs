// What Claude was asked to do, one after another: the queue and what is finished.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { asking } from './asking.mjs';
import { OUT, PROJECTS } from './config.mjs';
import { exported, file } from './projects.mjs';
import { inLine, read, write } from './util.mjs';

// projects/asks/<id>.json: [{ key, at, text, end, summary, seen, made, films }]. Claude ends one with `.venv/bin/python -m gromedit.project done`.
export const asksFile = id => path.join(PROJECTS, 'asks', `${id}.json`);
export const askedOf = id => read(asksFile(id)).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
const everyAsk = async () => Promise.all((await fs.readdir(path.join(PROJECTS, 'asks')).catch(() => [])).filter(f => /^(\d+|new|free|scan)\.json$/.test(f)).map(async f => [f.slice(0, -5), await askedOf(f.slice(0, -5))]));
const lastEnd = every => every.flatMap(([, l]) => l.map(a => a.end || '')).reduce((a, b) => a > b ? a : b, '');
const passed = every => every.flatMap(([, l]) => l.filter(a => a.end && a.text && !a.gone).map(a => a.at)).reduce((a, b) => a > b ? a : b, ''); // when the latest finished request was sent: older ones still open were skipped
const OTHER = { new: 'Make a new film', free: 'Free request', scan: 'Find trips' }; // requests that are not about one video: a film that has no number yet, anything typed in the queue
export const project = async id => OTHER[id] ? { name: OTHER[id] } : read(file(id));
export async function asks(id, p) {
  const list = await askedOf(id), first = list.find(a => !a.end); if (!first) return list;
  // one thread does them one after another: the clock of a request starts when the one before it ended
  const every = await everyAsk(), free = lastEnd(every), skipped = passed(every), from = a => a.at > free ? a.at : free, made = await fs.stat(path.join(OUT, `${id}.done.json`)).catch(() => null);
  const did = (p.log || []).filter(x => x.by === 'claude' && x.at > from(first));
  // Claude forgot to say it is done: its last edit is in the finished video and nothing has happened for ten minutes
  if (did.length && p.log.at(-1).by === 'claude' && await exported(id) === p.rev && made && Date.now() - made.mtimeMs > 6e5) Object.assign(first, { end: did.at(-1).at, summary: did.map(x => x.what).join(', ').slice(0, 400) });
  for (const a of list) if (!a.end) a.late = a.at < skipped || Date.now() - Date.parse(from(a)) > 72e5;
  return list;
}
const known = id => project(id).catch(e => { if (e.code === 'ENOENT') return null; throw e; }); // null: the video was deleted
// every unfinished request, in the order Claude takes them, those without an answer last. Seconds, because the clock of a phone may be off
export async function waiting() {
  const every = await everyAsk(), free = lastEnd(every), since = t => Math.max(0, Math.round((Date.now() - Date.parse(t)) / 1000));
  const open = (await Promise.all(every.filter(([, l]) => l.some(a => !a.end)).map(async ([id]) => { const p = await known(id); return p ? (await asks(id, p)).filter(a => !a.end).map(a => ({ id, name: p.name, ...a })) : []; }))).flat().sort((a, b) => !!a.late - !!b.late || (a.at < b.at ? -1 : 1));
  // a request that waits for the user is not late, however long the answer takes and whatever was finished before it
  const wait = open.length ? await asking().catch(() => null) : null, now = open.find(a => !a.late) || (wait && open[0]);
  if (now) now.late = false;
  return { open: open.map(({ id, name, key, at, text, late }) => ({ id, name, key, text, late, working: key === now?.key, seconds: since(key === now?.key && free > at ? free : at), ...(wait && key === now?.key && { wait }) })) };
}
// everything Claude ever finished, newest first: requests, and its edits that no request covers (asked in the thread, or older than the queue)
export async function finished() {
  const ids = (await fs.readdir(PROJECTS).catch(() => [])).filter(f => /^\d+\.json$/.test(f)).map(f => f.slice(0, -5));
  const videos = await Promise.all([...Object.keys(OTHER), ...ids].map(async id => { const p = await project(id); return { id, p, list: await asks(id, p) }; }));
  const names = new Map(videos.map(v => [v.id, v.p.name])), all = videos.flatMap(v => v.list.map(a => ({ ...a, id: names.has(a.made) ? a.made : v.id })));
  const edits = videos.flatMap(({ id, p }) => (p.log || []).filter(x => x.by === 'claude' && !all.some(a => a.id === id && x.at >= a.at && (a.end ? !a.gone && x.at <= a.end : !a.late))).map(x => ({ id, end: x.at, summary: x.what })));
  // one after another in one thread: the work on a request began when it was sent, or when the one before it ended
  const did = all.filter(a => a.end && !a.gone), took = a => a.text ? Math.max(0, Date.parse(a.end) - Date.parse(did.reduce((t, b) => b.end < a.end && b.end > t ? b.end : t, a.at))) / 1000 : undefined;
  return [...did.map(a => ({ ...a, took: took(a) })), ...edits].sort((a, b) => a.end < b.end ? 1 : -1).map(({ id, text, end, summary, took }) => ({ id, name: names.get(id), text, end, summary, took }));
}
export const ai = list => ({ run: list.filter(a => !a.end && !a.late).length, unseen: list.filter(a => a.end && !a.seen).length });
export const edit = (id, f) => inLine(async () => { // shortcut: .venv/bin/python -m gromedit.project done writes this file without waiting for this line, a clash needs both in the same millisecond
  const list = await asks(id, await project(id)); f(list);
  await fs.mkdir(path.dirname(asksFile(id)), { recursive: true }); await write(asksFile(id), list.slice(-500).map(({ late, ...a }) => a));
  return ai(list);
});
