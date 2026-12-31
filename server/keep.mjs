// What stays of a trip in Google Photos: projects/trips/keep/<trip>.json { picks: { day: { id: why } }, keep: { id: true | false } }.
// gromedit/keep.py writes picks (the suggestion), the page writes keep (what the user changed). Nothing is deleted here.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { OUT, TRIPS } from './config.mjs';
import { exported, file } from './projects.mjs';
import { waiting } from './requests.mjs';
import { trips } from './trips.mjs';
import { inLine, read, refuse, there, write } from './util.mjs';

const PICS = path.join(path.dirname(OUT), 'keep'), place = trip => path.join(TRIPS, 'keep', `${trip}.json`), DAY = /^\d{4}-\d\d-\d\d$/;
const list = async trip => (await read(path.join(TRIPS, `${trip.slice(0, 4)}.items.json`)).catch(() => ({})))[trip] || [];
const saved = trip => read(place(trip)).catch(e => { if (e.code === 'ENOENT') return { picks: {}, keep: {} }; throw e; });

// id: the first day of a trip, or the number of a film made from it
export async function look(id) {
  if (!DAY.test(id) && !/^\d{1,4}$/.test(id)) throw refuse(404, 'There is no such trip');
  if (!DAY.test(id)) await fs.access(file(id));
  const { years, partner } = await trips(), trip = years.flatMap(y => y.trips || []).find(t => DAY.test(id) ? t.id === id : t.films.includes(id)), items = trip ? await list(trip.id) : [];
  if (!items.length) throw refuse(404, 'There is no list of the Google Photos of this trip yet. Look for the trips of that year first.', { find: true });
  const { picks, keep } = await saved(trip.id), pics = new Set(await fs.readdir(PICS).catch(() => []));
  const films = await Promise.all(trip.films.map(async id => { const p = await read(file(id)), rev = await there(path.join(OUT, `${id}.mp4`)) ? await exported(id) : 0; return { id, name: p.name, made: !rev ? 'none' : rev === p.rev ? 'yes' : 'old' }; }));
  const run = (await waiting()).open.some(a => a.id === 'free' && !a.late && a.key.startsWith(`k${trip.id.replaceAll('-', '')}`));
  return { id: trip.id, title: trip.title, partner: trip.partner?.length || 0, google: partner, films, run, items: items.map(([id, at, video]) => {
    const day = picks[at.slice(0, 10)], first = day ? Object.hasOwn(day, id) : null; // null: nobody has chosen for this day yet, which is not the same as "goes"
    return { id, at: at.slice(0, 19), video: !!video, pic: pics.has(`${id}s.jpg`), clip: pics.has(`${id}.mp4`), first, keep: keep[id] ?? first, why: day?.[id] || '' };
  }) };
}
// { id, keep } changes one photo, { day } goes back to the suggestion of that day
export const choose = (trip, { id, keep, day } = {}) => inLine(async () => {
  if (!DAY.test(trip)) throw refuse(404, 'There is no such trip');
  const items = await list(trip), mine = day ? items.filter(x => x[1].startsWith(day)) : items.filter(x => x[0] === id);
  if (!mine.length || (day ? !DAY.test(day) : typeof keep !== 'boolean')) throw refuse(400, 'There is no such photo in this trip');
  const d = await saved(trip);
  if (day) for (const x of mine) delete d.keep[x[0]]; else d.keep[id] = keep;
  await fs.mkdir(path.dirname(place(trip)), { recursive: true }); await write(place(trip), d);
  return { ok: true };
});
