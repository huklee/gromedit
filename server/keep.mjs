// What stays of a trip in Google Photos: projects/trips/keep/<trip>.json { picks: { day: { id: why } }, keep: { id: true | false } }.
// gromedit/keep.py writes picks (the suggestion), the page writes keep (what the user changed).
// <trip>.bin.json { want: [ids], films: { number: YouTube id }, done: { id: time }, left: [ids], state, error, pid }: what the user confirmed. gromedit/bin.py moves it to the bin of Google Photos.
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DIR, OUT, PYTHON, TRIPS } from './config.mjs';
import { exported, file } from './projects.mjs';
import { waiting } from './requests.mjs';
import { trips } from './trips.mjs';
import { inLine, read, refuse, run, stamp, there, write } from './util.mjs';

const PICS = path.join(path.dirname(OUT), 'keep'), place = trip => path.join(TRIPS, 'keep', `${trip}.json`), DAY = /^\d{4}-\d\d-\d\d$/;
const list = async trip => (await read(path.join(TRIPS, `${trip.slice(0, 4)}.items.json`)).catch(() => ({})))[trip] || [];
const saved = trip => read(place(trip)).catch(e => { if (e.code === 'ENOENT') return { picks: {}, keep: {} }; throw e; });

// The small pictures of a trip, made from the files that are already on this Mac the first time somebody looks at it. What is not here is in missing.json.
const making = new Map(); // trip: true, or false when it failed. The page hears of that once, and looking again tries again
function make(trip) {
  if (making.get(trip) === false) { making.delete(trip); return { fail: true }; }
  if (!making.has(trip)) { making.set(trip, true); run(PYTHON, ['-m', 'gromedit.keep', 'prepare', trip], { cwd: DIR }).then(() => making.delete(trip), () => making.set(trip, false)); }
  return { load: true };
}

// What was confirmed, and whether it is still being moved. The program lives on without this server, so its number tells
const binned = async trip => { const d = await read(place(`${trip}.bin`)).catch(e => { if (e.code === 'ENOENT') return { want: [], done: {}, left: [] }; throw e; }); let run = d.state === 'run'; if (run) try { process.kill(d.pid, 0); } catch { run = false; } return { ...d, run, lost: d.state === 'run' && !run }; };
const moving = (b, id) => b.run && b.want.includes(id) && !b.done[id];

// id: the first day of a trip, or the number of a film made from it
export async function look(id) {
  if (!DAY.test(id) && !/^\d{1,4}$/.test(id)) throw refuse(404, 'There is no such trip');
  if (!DAY.test(id)) await fs.access(file(id));
  const { years, partner } = await trips(), trip = years.flatMap(y => y.trips || []).find(t => DAY.test(id) ? t.id === id : t.films.includes(id)), items = trip ? await list(trip.id) : [];
  if (!items.length) throw refuse(404, 'There is no list of the Google Photos of this trip yet. Look for the trips of that year first.', { find: true });
  const { picks, keep } = await saved(trip.id), b = await binned(trip.id), pics = new Set(await fs.readdir(PICS).catch(() => []));
  const films = await Promise.all(trip.films.map(async id => { const p = await read(file(id)), rev = await there(path.join(OUT, `${id}.mp4`)) ? await exported(id) : 0; return { id, name: p.name, made: !rev ? 'none' : rev === p.rev ? 'yes' : 'old', youtube: !!p.youtube }; }));
  const missing = new Set(Object.values(await read(path.join(PICS, 'sheets', trip.id, 'missing.json')).catch(() => ({}))).flat()), todo = items.some(([id]) => !pics.has(`${id}s.jpg`) && !missing.has(id));
  const asked = (await waiting()).open.some(a => a.id === 'free' && !a.late && a.key.startsWith(`k${trip.id.replaceAll('-', '')}`));
  return { id: trip.id, title: trip.title, partner: trip.partner?.length || 0, google: partner, films, run: asked, bin: b.want.length ? { run: b.run, done: b.want.filter(x => b.done[x]).length, total: b.want.length, left: b.left.length, error: b.lost ? 'aside' : b.error || '' } : null, ...(todo || making.get(trip.id)) && make(trip.id), items: items.map(([id, at, video]) => {
    const day = picks[at.slice(0, 10)], first = day ? Object.hasOwn(day, id) : null; // null: nobody has chosen for this day yet, which is not the same as "goes"
    return { id, at: at.slice(0, 19), video: !!video, pic: pics.has(`${id}s.jpg`), gone: missing.has(id), clip: pics.has(`${id}.mp4`), first, keep: keep[id] ?? first, bin: !!b.done[id], moving: moving(b, id), why: day?.[id] || '' };
  }) };
}
// { id, keep } changes one photo, { day } goes back to the suggestion of that day
export const choose = (trip, { id, keep, day } = {}) => inLine(async () => {
  if (!DAY.test(trip)) throw refuse(404, 'There is no such trip');
  const items = await list(trip), b = await binned(trip), mine = day ? items.filter(x => x[1].startsWith(day)) : items.filter(x => x[0] === id);
  if (!mine.length || (day ? !DAY.test(day) : typeof keep !== 'boolean')) throw refuse(400, 'There is no such photo in this trip');
  if (!day && (b.done[id] || moving(b, id))) throw refuse(409, 'This one is already on its way to the bin');
  const d = await saved(trip);
  if (day) { for (const x of mine) if (!b.done[x[0]] && !moving(b, x[0])) delete d.keep[x[0]]; } else d.keep[id] = keep;
  await fs.mkdir(path.dirname(place(trip)), { recursive: true }); await write(place(trip), d);
  return { ok: true };
});
// { ids }: the user confirmed that these move to the bin. All of them have to go by what is saved now, or the page showed something old
export const clear = (trip, { ids } = {}) => inLine(async () => {
  if (!DAY.test(trip) || !Array.isArray(ids)) throw refuse(404, 'There is no such trip');
  for (const f of await fs.readdir(path.join(TRIPS, 'keep')).catch(() => [])) if (f.endsWith('.bin.json') && (await binned(f.slice(0, -9))).run) throw refuse(409, 'Photos are being moved already. Wait until that is done');
  const found = (await trips()).years.flatMap(y => y.trips || []).find(t => t.id === trip), films = {};
  for (const id of found?.films || []) films[id] = (await read(file(id))).youtube;
  if (!Object.keys(films).length || !Object.values(films).every(Boolean)) throw refuse(409, 'Every film of the trip has to be on YouTube first');
  const { picks, keep } = await saved(trip), b = await binned(trip);
  const want = (await list(trip)).filter(([id, at]) => { const d = at.slice(0, 10), first = picks[d] ? Object.hasOwn(picks[d], id) : null; return ids.includes(id) && (keep[id] ?? first) === false && !b.done[id]; }).map(x => x[0]);
  if (!want.length || want.length !== ids.length) throw refuse(409, 'The choice has changed. Open this page again and look once more');
  const f = place(`${trip}.bin`), d = { want, films, done: b.done, left: [], state: 'run', error: '', pid: process.pid, key: String(process.hrtime.bigint()), at: stamp(Date.now()) };
  await fs.rm(place(trip).replace(/json$/, 'stop'), { force: true }); await write(f, d);
  const log = await fs.open(place(trip).replace(/json$/, 'bin.log'), 'a'), child = spawn(PYTHON, ['-m', 'gromedit.bin', trip], { cwd: DIR, detached: true, stdio: ['ignore', log.fd, log.fd] });
  child.on('error', () => write(f, { ...d, state: 'fail', error: 'aside' }));
  child.on('exit', async () => { const now = await read(f); if (now.state === 'run' && now.key === d.key) await write(f, { ...now, state: 'fail', error: 'aside' }); }); child.unref(); await log.close();
  return { ok: true };
});
export async function halt(trip) { // before its next step, never in the middle of one
  if (!DAY.test(trip) || !(await binned(trip)).run) throw refuse(404, 'There is no such trip');
  await fs.writeFile(place(trip).replace(/json$/, 'stop'), ''); return { ok: true };
}
