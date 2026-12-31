// Photos and videos sent from the browser: out/uploads/<trip>/
import { createWriteStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { UPLOADS } from './config.mjs';
import { inLine, plain, refuse, run, stamp, there, unused } from './util.mjs';

const MEDIA = /\.(mp4|mov|m4v|avi|mts|mkv|3gp|jpe?g|png|heic|heif)$/i; // the kinds gromedit/scan.py reads
async function uploadsOf(dir) { // the folder of a trip, only one that was made here
  if (typeof dir !== 'string' || !dir || dir !== plain(dir) || !await there(path.join(UPLOADS, dir))) throw refuse(404, 'The upload folder was not found. Please upload again');
  return path.join(UPLOADS, dir);
}
export const folder = ({ dir, name } = {}) => inLine(async () => { // a new one, or another name for one that is there
  const old = dir === undefined ? null : await uploadsOf(dir), want = plain(name).slice(0, 60).trim() || `${stamp(Date.now()).slice(0, 10)} upload`;
  if (want === dir) return { dir, path: old };
  await fs.mkdir(UPLOADS, { recursive: true });
  const to = await unused(UPLOADS, want); await (old ? fs.rename(old, to) : fs.mkdir(to));
  return { dir: path.basename(to), path: to };
});
export async function upload(req, dir, given) {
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
