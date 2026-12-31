// Loopback server for web/ (Range support is needed for video on iPhone) and for the edits in projects/. Reached through tailscale serve.
// It writes only uploaded photos and videos (out/uploads/), projects/<id>.json, their history, the requests to Claude (projects/asks/) and the Claude thread id, and starts only `.venv/bin/python -m gromedit.project render <id>`. A deleted video goes to the Trash of this Mac.
// It also passes requests on to that Claude thread through the bridge's local relay, which refuses browsers.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { gzipSync } from 'node:zlib';
import i18n from '../web/js/i18n.js';
const DIR = path.dirname(import.meta.dirname), ROOT = path.join(DIR, 'web'), PORT = +process.env.PORT || 58462;
const PROJECTS = process.env.TRIP_PROJECTS || path.join(DIR, 'projects'), OUT = process.env.TRIP_OUT || path.join(ROOT, 'data/samples');
const RELAY = process.env.TRIP_RELAY || 'http://127.0.0.1:47833/relay', THREAD = path.join(PROJECTS, 'relay-thread.txt'); // not .json: gromedit/project.py reads every .json there
const TYPE = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.mp4': 'video/mp4', '.m4a': 'audio/mp4', '.wav': 'audio/wav' };
const read = async p => JSON.parse(await fs.readFile(p, 'utf8'));
const refuse = (code, message, extra) => { const [text, ...args] = [message].flat(); return Object.assign(new Error(text), { code, extra, args }); }; // message: a sentence of ko.js, or [sentence, what goes into it]

// sizes are read at request time, so the page never shows an old number
async function storage() {
  const at = p => path.join(ROOT, 'data', p), du = async (dir, end) => (await Promise.all((await fs.readdir(dir).catch(() => [])).filter(f => f.endsWith(end)).map(f => fs.stat(path.join(dir, f))))).reduce((a, s) => a + s.size, 0);
  const videos = await Promise.all((await fs.readdir(OUT)).filter(f => /^\d+\.mp4$/.test(f)).map(async f => ({ id: f.slice(0, -4), bytes: (await fs.stat(path.join(OUT, f))).size })));
  const trips = await Promise.all((await read(at('index.json'))).map(async t => ({ name: t.name, bytes: (await read(at(t.slug + '/scan.json'))).items.reduce((a, r) => a + r.bytes, 0) })));
  const d = await fs.statfs(ROOT);
  return { videos, trips, work: await du(at('media'), '.mp4') + await du(path.join(DIR, 'out/cache'), '.mov') + await du(PIECES, '.mp4'), free: d.bavail * d.bsize, total: d.blocks * d.bsize };
}

/* ---------- edits ---------- */
const NUM = { gain: [0, 4], speed: [.25, 8], focus: [0, 1], zoom: [1, 4], zoom_y: [0, 1], gamma: [.3, 4], push: [0, .5], music: [0, 2] };
const TEXT = ['caption', 'title', 'subtitle', 'note', 'pop', 'hud', 'tag'], FLAG = ['freeze', 'stabilize'];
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
async function write(file, data) { const tmp = `${file}.${process.pid}.tmp`; await fs.writeFile(tmp, JSON.stringify(data, null, 1)); await fs.rename(tmp, file); }
const file = id => path.join(PROJECTS, `${id}.json`), past = id => path.join(PROJECTS, 'history', id);
const exported = async id => (await read(path.join(OUT, `${id}.done.json`)).catch(() => ({}))).rev || 0;
const versions = async id => (await fs.readdir(past(id)).catch(() => [])).filter(f => /^\d+\.json$/.test(f)).sort();

let queue = Promise.resolve(); // one save at a time, so two of them cannot pass the revision check together
const inLine = f => queue = queue.catch(() => {}).then(f);
const save = (id, body) => inLine(async () => {
  const p = await read(file(id)), now = Date.now();
  if (body?.rev !== p.rev) throw refuse(409, 'It was changed somewhere else first', { rev: p.rev });
  check(body.clips, await read(path.join(ROOT, 'data/library.json')));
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
const remove = ({ ids } = {}) => inLine(async () => {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || !ids.every(id => typeof id === 'string' && /^\d{1,4}$/.test(id))) throw refuse(400, 'Please choose the films to delete');
  const films = await Promise.all(ids.map(async id => ({ id, p: await read(file(id)) })));
  for (const { id, p } of films) { // before anything moves
    if (child && job.id === id) throw refuse(409, ['Film {0} is being made right now, so it cannot be deleted', id]);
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

let job = null, child = null;
function render(id) {
  if (child) throw refuse(409, ['Film {0} is being made', job.id]);
  const j = job = { id, state: 'run', done: 0, total: 0 };
  let tail = '';
  child = spawn(path.join(DIR, '.venv/bin/python'), ['-m', 'gromedit.project', 'render', id], { cwd: DIR, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); // own group, so a cancel also stops its ffmpegs
  const see = b => { tail = (tail + b).slice(-2000); const m = [...tail.matchAll(/PROGRESS (\d+)\/(\d+)/g)].at(-1); if (m) { j.done = +m[1]; j.total = +m[2]; } };
  child.stdout.on('data', see); child.stderr.on('data', see);
  child.on('error', e => { child = null; j.state = 'fail'; j.error = e.message; });
  child.on('close', code => { child = null; if (j.state === 'run') { j.state = code === 0 ? 'done' : 'fail'; if (code !== 0) j.error = tail.replace(/PROGRESS.*\n/g, '').trim().split('\n').at(-1).replaceAll(DIR, '').slice(-300); } });
  return j;
}

// one cut's worth of a preview copy: as it is, or (s) smaller for a phone. Times are thirds of a second: gromedit/library.py puts a key frame on each.
const PIECES = process.env.TRIP_PIECES || path.join(DIR, 'out/pieces'); // the ones for a phone are kept: making one takes about half a second, and a film has more than a hundred
let made = 0;
async function keep(name, b) {
  await fs.mkdir(PIECES, { recursive: true }); const tmp = path.join(PIECES, `.${process.pid}-${serial++}`); await fs.writeFile(tmp, b); await fs.rename(tmp, path.join(PIECES, name));
  if (made++ % 100) return; // now and then the oldest go, over 1 GB
  let sum = 0; const all = await Promise.all((await fs.readdir(PIECES)).filter(f => f.endsWith('.mp4')).map(async f => { const p = path.join(PIECES, f), s = await fs.stat(p); return { p, size: s.size, at: s.mtimeMs }; }));
  for (const x of all.sort((a, b) => b.at - a.at)) if ((sum += x.size) > 1e9) await fs.rm(x.p, { force: true });
}
let ffmpeg, cutting = 0, serial = 0; const queued = [];
const run = (cmd, args) => new Promise((ok, no) => { let out = ''; const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] }); p.stdout.on('data', b => { out += b; }); p.on('error', no); p.on('close', code => code === 0 ? ok(out.trim()) : no(new Error(`${path.basename(cmd)} ${code}`))); });
async function piece(name) {
  const m = /^([\w-]+)\.(\d{1,5})-(\d{1,5})(s?)\.mp4$/.exec(name), a = +m?.[2], b = +m?.[3];
  if (!m || b <= a || b - a > 360) throw refuse(404, 'There is no such piece');
  const src = path.join(ROOT, 'data/media', m[1] + '.mp4'), tmp = path.join(os.tmpdir(), `piece-${process.pid}-${serial++}.mp4`);
  await fs.access(src);
  const old = m[4] && await fs.readFile(path.join(PIECES, name)).catch(() => null); if (old) return old;
  if (cutting >= 4) await new Promise(r => queued.push(r)); else cutting++;
  try {
    ffmpeg ??= run(path.join(DIR, '.venv/bin/python'), ['-c', 'import imageio_ffmpeg as i; print(i.get_ffmpeg_exe())']);
    await run(await ffmpeg, ['-v', 'error', '-nostdin', '-y', '-ss', String(a / 3 + (m[4] ? 0 : .01)), '-i', src, '-t', String((b - a) / 3), ...(m[4] ? ['-vf', 'scale=640:360', '-c:v', 'h264_videotoolbox', '-b:v', '450k', '-g', '15', '-bf', '0', '-c:a', 'aac', '-b:a', '56k'] : ['-c', 'copy', '-avoid_negative_ts', 'make_zero']), '-movflags', '+faststart', tmp]);
    const data = await fs.readFile(tmp); if (m[4]) await keep(name, data).catch(e => console.error(e)); return data;
  } finally { const next = queued.shift(); if (next) next(); else cutting--; fs.unlink(tmp).catch(() => {}); }
}

async function bodyOf(req) {
  let body = '';
  for await (const b of req.setEncoding('utf8')) if ((body += b).length > 3e6) throw refuse(413, 'That is too large');
  try { return JSON.parse(body); } catch { throw refuse(400, 'The content cannot be read'); }
}

/* ---------- photos and videos sent from the browser: out/uploads/<trip>/ ---------- */
const UPLOADS = process.env.TRIP_UPLOADS || path.join(DIR, 'out/uploads'), MEDIA = /\.(mp4|mov|m4v|avi|mts|mkv|3gp|jpe?g|png|heic|heif)$/i; // the kinds gromedit/scan.py reads
const plain = v => String(v ?? '').normalize('NFC').replace(/[\/\\:"`$\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '').trim(); // a name that is safe in a path and in a quoted command
const there = p => fs.access(p).then(() => true, () => false);
const unused = async (dir, name, ext = '') => { for (let n = 1; ; n++) { const p = path.join(dir, `${name}${n > 1 ? ` ${n}` : ''}${ext}`); if (!await there(p)) return p; } };
async function uploadsOf(dir) { // the folder of a trip, only one that was made here
  if (typeof dir !== 'string' || !dir || dir !== plain(dir) || !await there(path.join(UPLOADS, dir))) throw refuse(404, 'The upload folder was not found. Please upload again');
  return path.join(UPLOADS, dir);
}
const folder = ({ dir, name } = {}) => inLine(async () => { // a new one, or another name for one that is there
  const old = dir === undefined ? null : await uploadsOf(dir), want = plain(name).slice(0, 60).trim() || `${stamp(Date.now()).slice(0, 10)} upload`;
  if (want === dir) return { dir, path: old };
  await fs.mkdir(UPLOADS, { recursive: true });
  const to = await unused(UPLOADS, want); await (old ? fs.rename(old, to) : fs.mkdir(to));
  return { dir: path.basename(to), path: to };
});
async function upload(req, dir, given) {
  const home = await uploadsOf(dir), name = plain(given), ext = path.extname(name), size = +req.headers['content-length'] || 0, d = await fs.statfs(home);
  if (!MEDIA.test(name)) throw refuse(415, 'This kind of file cannot be used');
  if (d.bavail * d.bsize - size < 5e9) throw refuse(507, 'There is not enough free space on the computer'); // rendering needs room too
  const base = name.slice(0, -ext.length).slice(0, 60).trim() || 'file', part = path.join(home, `.${process.pid}-${Math.random().toString(36).slice(2)}${ext}`), jpg = `${part}.jpg`; // gromedit/scan.py skips names with a dot in front
  try {
    await pipeline(req, createWriteStream(part));
    const heic = /^\.hei[cf]$/i.test(ext); // the preview and the renderer cannot open these
    if (heic) await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '92', part, '--out', jpg]).catch(() => { throw refuse(415, 'The photo cannot be read'); });
    const taken = new Date(+req.headers['x-modified'] || Date.now()); await fs.utimes(heic ? jpg : part, taken, taken); // gromedit/scan.py falls back to it when the file has no date inside
    return await inLine(async () => { const to = await unused(home, base, heic ? '.jpg' : ext); await fs.rename(heic ? jpg : part, to); return { name: path.basename(to) }; });
  } finally { for (const f of [part, jpg]) await fs.rm(f, { force: true }); }
}

/* ---------- trips in Google Photos: projects/trips/<year>.json, written by gromedit/trips.py ---------- */
const TRIPS = path.join(PROJECTS, 'trips'), LIBRARY = process.env.TRIP_LIBRARY || path.join(os.homedir(), 'Library/Application Support/gphotos-sidecar/library.json');
let counted = {}; // how many there are of every year, from a local list of capture times. Looks for nothing
async function perYear() {
  const s = await fs.stat(LIBRARY).catch(() => null); if (!s) return { years: {} };
  if (counted.mtime !== s.mtimeMs) {
    const { at, items } = await read(LIBRARY), years = {};
    for (const [, t, video] of items) { const y = new Date(t).getFullYear(), n = years[y] ??= [0, 0]; n[video ? 1 : 0]++; }
    counted = { mtime: s.mtimeMs, at, years };
  }
  return counted;
}
async function trips() {
  const { at, years } = await perYear(), done = await Promise.all((await fs.readdir(TRIPS).catch(() => [])).filter(f => /^\d{4}\.json$/.test(f)).map(f => read(path.join(TRIPS, f))));
  const here = new Set((await fs.readdir(PROJECTS)).map(f => f.replace(/\.json$/, ''))); // without the deleted ones
  const running = (await waiting()).open.filter(a => !a.late), open = running.filter(a => a.id === 'scan'), asked = await askedOf('new'), mark = t => `t${t.id.replaceAll('-', '')}`; // the key of a request to make a film begins with the trip
  for (const t of done.flatMap(d => d.trips)) {
    t.make = running.some(a => a.id === 'new' && a.key.startsWith(mark(t)));
    t.films = [...new Set([...t.films, ...asked.filter(a => a.made && a.key.startsWith(mark(t))).flatMap(a => a.films || [a.made])])].filter(id => here.has(id));
  }
  const all = new Set([...Object.keys(years).map(Number), ...done.map(d => d.year), new Date().getFullYear()]);
  return { at, years: [...all].sort((a, b) => b - a).map(year => { const d = done.find(d => d.year === year); return { year, photos: years[year]?.[0] || 0, videos: years[year]?.[1] || 0, at: d?.at, trips: d?.trips, run: open.some(a => a.key.startsWith(`y${year}`)) }; }) };
}
const takeOut = ({ id, out } = {}) => inLine(async () => {
  const f = path.join(TRIPS, `${String(id).slice(0, 4)}.json`);
  if (!/^\d{4}-\d\d-\d\d$/.test(id) || typeof out !== 'boolean') throw refuse(400, 'There is no such trip');
  const d = await read(f), t = d.trips.find(t => t.id === id); if (!t) throw refuse(404, 'There is no such trip');
  t.out = out; await write(f, d);
});

/* ---------- Claude thread ---------- */
const thread = () => fs.readFile(THREAD, 'utf8').catch(e => { if (e.code === 'ENOENT') return ''; throw e; });
async function setThread(v) {
  const id = typeof v === 'string' ? v.trim().split(/[:/#]|%3A/i).pop() : null; // a pasted link ends with the id
  if (id === null || !/^[A-Za-z0-9-]{0,255}$/.test(id)) throw refuse(400, 'A thread ID can only have letters, numbers and -');
  await fs.mkdir(PROJECTS, { recursive: true }); await fs.writeFile(THREAD, id);
  return { thread: id };
}
// projects/asks/<id>.json: [{ key, at, text, end, summary, seen, made, films }]. Claude ends one with `.venv/bin/python -m gromedit.project done`.
const stamp = t => new Date(t - new Date(t).getTimezoneOffset() * 6e4).toISOString().slice(0, 19), asksFile = id => path.join(PROJECTS, 'asks', `${id}.json`);
const askedOf = id => read(asksFile(id)).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
const everyAsk = async () => Promise.all((await fs.readdir(path.join(PROJECTS, 'asks')).catch(() => [])).filter(f => /^(\d+|new|free|scan)\.json$/.test(f)).map(async f => [f.slice(0, -5), await askedOf(f.slice(0, -5))]));
const lastEnd = every => every.flatMap(([, l]) => l.map(a => a.end || '')).reduce((a, b) => a > b ? a : b, '');
const passed = every => every.flatMap(([, l]) => l.filter(a => a.end && a.text && !a.gone).map(a => a.at)).reduce((a, b) => a > b ? a : b, ''); // when the latest finished request was sent: older ones still open were skipped
const OTHER = { new: 'Make a new film', free: 'Free request', scan: 'Find trips' }; // requests that are not about one video: a film that has no number yet, anything typed in the queue
const project = async id => OTHER[id] ? { name: OTHER[id] } : read(file(id));
async function asks(id, p) {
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
async function waiting() {
  const every = await everyAsk(), free = lastEnd(every), since = t => Math.max(0, Math.round((Date.now() - Date.parse(t)) / 1000));
  const open = (await Promise.all(every.filter(([, l]) => l.some(a => !a.end)).map(async ([id]) => { const p = await known(id); return p ? (await asks(id, p)).filter(a => !a.end).map(a => ({ id, name: p.name, ...a })) : []; }))).flat().sort((a, b) => !!a.late - !!b.late || (a.at < b.at ? -1 : 1));
  const now = open.find(a => !a.late);
  return { open: open.map(({ id, name, key, at, text, late }) => ({ id, name, key, text, late, working: key === now?.key, seconds: since(key === now?.key && free > at ? free : at) })) };
}
// everything Claude ever finished, newest first: requests, and its edits that no request covers (asked in the thread, or older than the queue)
async function finished() {
  const ids = (await fs.readdir(PROJECTS).catch(() => [])).filter(f => /^\d+\.json$/.test(f)).map(f => f.slice(0, -5));
  const videos = await Promise.all([...Object.keys(OTHER), ...ids].map(async id => { const p = await project(id); return { id, p, list: await asks(id, p) }; }));
  const names = new Map(videos.map(v => [v.id, v.p.name])), all = videos.flatMap(v => v.list.map(a => ({ ...a, id: names.has(a.made) ? a.made : v.id })));
  const edits = videos.flatMap(({ id, p }) => (p.log || []).filter(x => x.by === 'claude' && !all.some(a => a.id === id && x.at >= a.at && (a.end ? !a.gone && x.at <= a.end : !a.late))).map(x => ({ id, end: x.at, summary: x.what })));
  // one after another in one thread: the work on a request began when it was sent, or when the one before it ended
  const did = all.filter(a => a.end && !a.gone), took = a => a.text ? Math.max(0, Date.parse(a.end) - Date.parse(did.reduce((t, b) => b.end < a.end && b.end > t ? b.end : t, a.at))) / 1000 : undefined;
  return [...did.map(a => ({ ...a, took: took(a) })), ...edits].sort((a, b) => a.end < b.end ? 1 : -1).map(({ id, text, end, summary, took }) => ({ id, name: names.get(id), text, end, summary, took }));
}
const ai = list => ({ run: list.filter(a => !a.end && !a.late).length, unseen: list.filter(a => a.end && !a.seen).length });
const edit = (id, f) => inLine(async () => { // shortcut: .venv/bin/python -m gromedit.project done writes this file without waiting for this line, a clash needs both in the same millisecond
  const list = await asks(id, await project(id)); f(list);
  await fs.mkdir(path.dirname(asksFile(id)), { recursive: true }); await write(asksFile(id), list.slice(-500).map(({ late, ...a }) => a));
  return ai(list);
});
async function relay(text, ask) {
  if (ask && !(/^(\d{1,4}|new|free|scan)$/.test(ask.id) && /^[a-z0-9]{1,20}$/.test(ask.key) && typeof ask.text === 'string' && ask.text.length <= 4000)) throw refuse(400, 'The request is not valid');
  if (ask) await project(ask.id);
  if (typeof text !== 'string' || !text.trim() || text.length > 3e5) throw refuse(400, 'The request is empty or too long');
  const id = await thread();
  if (!id) throw refuse(428, 'Please enter the Claude thread ID first');
  let r, said;
  try { r = await fetch(RELAY, { method: 'POST', body: JSON.stringify({ id, text }), signal: AbortSignal.timeout(20000) }); said = await r.text(); }
  catch (e) { throw refuse(502, e.name === 'TimeoutError' ? 'No answer in time. It may have arrived, so check the thread first' : 'Could not reach the Claude bridge. Please check that it is running'); }
  if (r.ok) return { ok: true, ...(ask && await edit(ask.id, l => l.push({ key: ask.key, at: stamp(Date.now()), text: ask.text }))) };
  if (/unknown thread/.test(said)) throw refuse(409, 'That thread was not found. Check the ID, and that the thread has been used in the bridge at least once');
  if (r.status === 404) throw refuse(502, 'The running Claude bridge has no relay. Please update the bridge');
  throw refuse(502, ['The Claude bridge refused it ({0}): {1}', r.status, said.slice(0, 200)]);
}

async function api(req, url) {
  const [, , kind, id, what, rev] = url.split('/');
  if (kind === 'job') {
    if (req.method === 'DELETE' && child) { job.state = 'stop'; process.kill(-child.pid); }
    return job || {};
  }
  if (kind === 'uploads') { if (req.method === 'POST') return folder(await bodyOf(req)); if (req.method === 'PUT') return upload(req, id, what); }
  if (kind === 'trips') { if (req.method === 'POST') await takeOut(await bodyOf(req)); return trips(); }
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
  if (what === 'state') { const p = await read(file(id)); return { rev: p.rev, exported: await exported(id), job, ai: ai(await asks(id, p)) }; }
  if (what === 'changes') { const p = await read(file(id)); return { asks: await asks(id, p), log: p.log || [] }; }
  if (what === 'seen' && req.method === 'POST') return edit(id, l => l.forEach(a => { if (a.end) a.seen = true; }));
  if (what === 'history' && /^\d{1,9}$/.test(rev || '')) return { clips: (await read(path.join(past(id), `${rev.padStart(5, '0')}.json`))).clips };
  if (what === 'history') return Promise.all((await versions(id)).reverse().map(async f => { const p = await read(path.join(past(id), f)); return { rev: p.rev, saved: p.saved, cuts: p.clips.length, by: p.log?.at(-1)?.by, what: p.log?.at(-1)?.what }; }));
  if (what) throw refuse(404, 'There is no such address');
  if (req.method === 'PUT') return save(id, await bodyOf(req));
  return { ...await read(file(id)), exported: await exported(id) };
}

http.createServer({ requestTimeout: 0 }, async (req, res) => { // a long video from a phone takes more than the usual five minutes
  const end = (code, head = {}) => res.writeHead(code, head).end();
  const json = (code, data) => res.writeHead(code, { 'Content-Type': TYPE['.json'], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(JSON.stringify(data));
  let isApi = false;
  const lang = /(?:^|; )lang=(\w+)/.exec(req.headers.cookie || '')?.[1], say = (s, ...a) => i18n.tell(lang, s, ...a); // the page keeps its language in this cookie
  try {
    const name = decodeURIComponent(req.url.split('?')[0]), host = req.headers.host || '';
    isApi = name.startsWith('/api/');
    if (!/^(localhost|127\.0\.0\.1|[\w-]+\.[\w-]+\.ts\.net)(:\d+)?$/.test(host)) return end(403); // a foreign name pointed at this address
    if (isApi) {
      // another website open in the same browser must not be able to change an edit
      if (req.method !== 'GET' && (!req.headers.origin || new URL(req.headers.origin).host !== host || req.headers['content-type'] !== (req.method === 'PUT' && name.startsWith('/api/uploads/') ? 'application/octet-stream' : 'application/json'))) return json(403, { error: say('Only this page can change things') });
      return json(200, await api(req, name));
    }
    if (!['GET', 'HEAD'].includes(req.method)) return end(405);
    if (name === '/storage.json') return json(200, await storage());
    if (name.startsWith('/piece/')) { const b = await piece(name.slice(7)); return res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': b.length, 'Cache-Control': 'max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }).end(b); }
    const target = name.startsWith('/data/samples/') ? path.join(OUT, name.slice(14)) : path.join(ROOT, name.endsWith('/') ? name + 'index.html' : name);
    if (!(target.startsWith(ROOT + path.sep) || target.startsWith(OUT + path.sep)) || !TYPE[path.extname(target)]) return end(404);
    const { size } = await fs.stat(target);
    const head = { 'Content-Type': TYPE[path.extname(target)], 'Accept-Ranges': 'bytes', 'Cache-Control': name.startsWith('/data/media/') ? 'max-age=31536000, immutable' : 'no-cache', 'X-Content-Type-Options': 'nosniff' };
    if (/^(text|application\/json)/.test(head['Content-Type']) && /gzip/.test(req.headers['accept-encoding'] || '')) { const b = gzipSync(await fs.readFile(target)); return res.writeHead(200, { 'Content-Type': head['Content-Type'], 'Cache-Control': head['Cache-Control'], 'X-Content-Type-Options': 'nosniff', 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': b.length }).end(req.method === 'HEAD' ? undefined : b); }
    let start = 0, stop = size - 1, code = 200;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      start = m[1] ? +m[1] : Math.max(0, size - +m[2]);
      if (m[1] && m[2]) stop = Math.min(+m[2], stop);
      if (start > stop) return end(416, { 'Content-Range': `bytes */${size}` });
      code = 206; head['Content-Range'] = `bytes ${start}-${stop}/${size}`;
    }
    res.writeHead(code, { ...head, 'Content-Length': stop - start + 1 });
    if (req.method === 'HEAD' || !size) return res.end();
    const s = createReadStream(target, { start, end: stop }).on('error', () => res.destroy());
    res.on('close', () => s.destroy()); // scrubbing drops hundreds of requests half way
    s.pipe(res);
  } catch (e) {
    const code = typeof e.code === 'number' ? e.code : e.code === 'ENOENT' ? 404 : isApi ? 500 : 400;
    if (code === 500) console.error(e);
    if (res.headersSent) res.destroy(); else if (isApi) json(code, { error: code === 500 ? say('Something went wrong on the server') : e.code === 'ENOENT' ? say('Not found') : say(e.message, ...e.args || []), ...e.extra }); else end(code);
  }
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT}`));
