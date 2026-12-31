// The edits: projects/<id>.json and their earlier versions. Checking, saving, deleting.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { OUT, PROJECTS, WEB } from './config.mjs';
import { rendering } from './render.mjs';
import { ai, asks, asksFile } from './requests.mjs';
import { file, past, versions } from './projects.mjs';
import { inLine, plain, read, refuse, run, there, unused, write } from './util.mjs';

const NUM = { gain: [0, 4], speed: [.25, 8], focus: [0, 1], zoom: [1, 4], zoom_y: [0, 1], gamma: [.3, 4], push: [0, .5], music: [0, 2], bgm_in: [0, 36000] };
const TEXT = ['caption', 'title', 'subtitle', 'note', 'pop', 'hud', 'tag'], FLAG = ['freeze', 'stabilize', 'bgm_fade_in', 'bgm_fade_out'];
const num = (v, a, b) => typeof v === 'number' && v >= a && v <= b; // also refuses NaN
const line = v => typeof v === 'string' && v.length <= 200 && !/[\u0000-\u0009\u000b-\u001f]/.test(v);
const rows = (v, ok) => Array.isArray(v) && v.length <= 50 && v.every(x => Array.isArray(x) && ok(x));
// values end up in an ffmpeg filter, so anything not known here is refused
function check(clips, lib) {
  const items = new Map(lib.items.map(i => [i.id, i])), keys = new Set(lib.music.map(m => m.key)), ids = new Set();
  if (!Array.isArray(clips) || !clips.length || clips.length > 800) throw refuse(400, 'There are no cuts, or too many');
  clips.forEach((c, n) => {
    const bad = what => refuse(400, ['Cut {0} has a wrong value: {1}', n + 1, what]), it = items.get(c?.src);
    if (!it) throw bad('src');
    if (typeof c.id !== 'string' || !/^[\w-]{1,40}$/.test(c.id) || ids.has(c.id)) throw bad('id');
    ids.add(c.id);
    if (!num(c.in, 0, 36000) || !num(c.out, 0, 36000) || c.out <= c.in || (it.kind !== 'photo' && !c.freeze && c.out > it.seconds + 1)) throw bad('in/out');
    for (const [k, v] of Object.entries(c)) {
      const ok = ['id', 'src', 'in', 'out'].includes(k) || (k === 'rotate' ? v === 0 || v === 180 : Object.hasOwn(NUM, k) ? num(v, ...NUM[k]) : TEXT.includes(k) ? line(v) : FLAG.includes(k) ? typeof v === 'boolean' : k === 'bgm' ? keys.has(v) : k === 'title_color' ? /^0x[0-9a-f]{6}$/i.test(v)
        : k === 'subs' ? rows(v, x => num(x[0], 0, 36000) && num(x[1], 0, 36000) && line(x[2]) && x.length <= 4 && (x[3] === undefined || /^(white|0x[0-9a-f]{6})$/i.test(x[3])))
        : k === 'narr' ? rows(v, x => num(x[0], 0, 36000) && num(x[1], 0, 36000) && line(x[2]) && x.length === 3)
        : k === 'sfx' ? rows(v, x => num(x[0], 0, 36000) && lib.sfx.includes(x[1]) && x.length === 2) : false);
      if (!ok) throw bad(k);
    }
  });
}
export const save = (id, body) => inLine(async () => {
  const p = await read(file(id)), now = Date.now();
  if (body?.rev !== p.rev) throw refuse(409, 'It was changed somewhere else first', { rev: p.rev });
  check(body.clips, await read(path.join(WEB, 'data/library.json')));
  if (typeof body.memo !== 'string' || body.memo.length > 4000 || typeof body.what !== 'string' || body.what.length > 200) throw refuse(400, 'The note is too long');
  const last = p.log?.at(-1), old = await versions(id);
  // a version is kept every five minutes of work, and always before touching something Claude made; the very first one is never dropped
  if (last?.by !== 'web' || !old.length || now - (await fs.stat(path.join(past(id), old.at(-1)))).mtimeMs > 3e5) {
    await fs.mkdir(past(id), { recursive: true });
    await write(path.join(past(id), `${String(p.rev).padStart(5, '0')}.json`), p);
    for (const f of old.slice(1, Math.max(1, old.length - 59))) await fs.unlink(path.join(past(id), f));
  }
  const saved = new Date(now - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 19), entry = { rev: p.rev + 1, at: saved, by: 'web', what: body.what };
  const log = [...(p.log || [])];
  if (last?.by === 'web' && Date.parse(saved) - Date.parse(last.at) < 3e5) { log.pop(); entry.what = [...new Set([...last.what.split(', '), ...body.what.split(', ')])].filter(Boolean).join(', ').slice(0, 200); }
  await write(file(id), { ...p, clips: body.clips, memo: body.memo, rev: p.rev + 1, saved, log: [...log, entry].slice(-200) });
  return { rev: p.rev + 1 };
});

// a video leaves the list with its edit, history, requests and finished file. All of it goes to the Trash in one folder, so it can be put back; photos and originals are not touched
// out/samples/<id>.json stays: gromedit/plans.py makes the style examples from it
export const remove = ({ ids } = {}) => inLine(async () => {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || !ids.every(id => typeof id === 'string' && /^\d{1,4}$/.test(id))) throw refuse(400, 'Please choose the films to delete');
  const films = await Promise.all(ids.map(async id => ({ id, p: await read(file(id)) })));
  for (const { id, p } of films) { // before anything moves
    if (rendering() === id) throw refuse(409, ['Film {0} is being made right now, so it cannot be deleted', id]);
    if (ai(await asks(id, p)).run) throw refuse(409, ['Claude is working on film {0}, so it cannot be deleted now', id]);
  }
  for (const { id, p } of films) {
    const home = await unused(PROJECTS, `gromedit ${id} ${plain(p.name).slice(0, 60)}`), moved = [];
    try {
      for (const [from, to] of [[file(id), `projects/${id}.json`], [past(id), `projects/history/${id}`], [asksFile(id), `projects/asks/${id}.json`], ...['mp4', 'jpg', 'done.json'].map(e => [path.join(OUT, `${id}.${e}`), `web/data/samples/${id}.${e}`])]) {
        if (!await there(from)) continue;
        await fs.mkdir(path.dirname(path.join(home, to)), { recursive: true }); await fs.rename(from, path.join(home, to)); moved.push([from, path.join(home, to)]);
      }
      if (process.env.TRIP_TRASH) await fs.rename(home, path.join(process.env.TRIP_TRASH, path.basename(home))); else await run('/usr/bin/trash', [home]); // tests have their own trash
    } catch (e) { for (const [from, to] of moved) await fs.rename(to, from); await fs.rm(home, { recursive: true, force: true }); throw e; }
    const index = path.join(OUT, 'index.json'); await write(index, (await read(index)).filter(d => d.id !== id));
  }
  return { ids };
});
