// How much room everything takes.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DIR, OUT, PIECES, WEB } from './config.mjs';
import { read } from './util.mjs';

// sizes are read at request time, so the page never shows an old number
export async function storage() {
  const at = p => path.join(WEB, 'data', p), du = async (dir, end) => (await Promise.all((await fs.readdir(dir).catch(() => [])).filter(f => f.endsWith(end)).map(f => fs.stat(path.join(dir, f))))).reduce((a, s) => a + s.size, 0);
  const videos = await Promise.all((await fs.readdir(OUT)).filter(f => /^\d+\.mp4$/.test(f)).map(async f => ({ id: f.slice(0, -4), bytes: (await fs.stat(path.join(OUT, f))).size })));
  const trips = await Promise.all((await read(at('index.json'))).map(async t => ({ name: t.name, bytes: (await read(at(t.slug + '/scan.json'))).items.reduce((a, r) => a + r.bytes, 0) })));
  const d = await fs.statfs(WEB);
  return { videos, trips, work: await du(at('media'), '.mp4') + await du(path.join(DIR, 'out/cache'), '.mov') + await du(PIECES, '.mp4'), free: d.bavail * d.bsize, total: d.blocks * d.bsize };
}
