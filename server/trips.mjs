// Trips in Google Photos: projects/trips/<year>.json, written by gromedit/trips.py
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { LIBRARY, PROJECTS, TRIPS } from './config.mjs';
import { askedOf, waiting } from './requests.mjs';
import { inLine, read, refuse, write } from './util.mjs';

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
// Google Photos opens a photo that only the partner has under the partner's own address: projects/google-partner.txt holds its id
const partner = () => fs.readFile(path.join(PROJECTS, 'google-partner.txt'), 'utf8').then(s => s.trim(), () => '');
export async function trips() {
  const { at, years } = await perYear(), done = await Promise.all((await fs.readdir(TRIPS).catch(() => [])).filter(f => /^\d{4}\.json$/.test(f)).map(f => read(path.join(TRIPS, f))));
  const here = new Set((await fs.readdir(PROJECTS)).map(f => f.replace(/\.json$/, ''))); // without the deleted ones
  const running = (await waiting()).open.filter(a => !a.late), open = running.filter(a => a.id === 'scan'), asked = await askedOf('new'), mark = t => `t${t.id.replaceAll('-', '')}`; // the key of a request to make a film begins with the trip
  for (const t of done.flatMap(d => d.trips)) {
    t.make = running.some(a => a.id === 'new' && a.key.startsWith(mark(t)));
    t.films = [...new Set([...t.films, ...asked.filter(a => a.made && a.key.startsWith(mark(t))).flatMap(a => a.films || [a.made])])].filter(id => here.has(id));
  }
  const all = new Set([...Object.keys(years).map(Number), ...done.map(d => d.year), new Date().getFullYear()]);
  return { at, partner: await partner(), years: [...all].sort((a, b) => b - a).map(year => { const d = done.find(d => d.year === year); return { year, photos: years[year]?.[0] || 0, videos: years[year]?.[1] || 0, at: d?.at, trips: d?.trips, run: open.some(a => a.key.startsWith(`y${year}`)) }; }) };
}
export const takeOut = ({ id, out } = {}) => inLine(async () => {
  const f = path.join(TRIPS, `${String(id).slice(0, 4)}.json`);
  if (!/^\d{4}-\d\d-\d\d$/.test(id) || typeof out !== 'boolean') throw refuse(400, 'There is no such trip');
  const d = await read(f), t = d.trips.find(t => t.id === id); if (!t) throw refuse(404, 'There is no such trip');
  t.out = out; await write(f, d);
});
