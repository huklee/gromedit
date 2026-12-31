// Preview pieces, cut from the copies library.py made.
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PIECES, PYTHON, WEB } from './config.mjs';
import { refuse, run } from './util.mjs';

// one cut's worth of a preview copy: as it is, or (s) smaller for a phone. Times are thirds of a second: gromedit/library.py puts a key frame on each.
// the ones for a phone are kept: making one takes about half a second, and a film has more than a hundred
let made = 0;
async function keep(name, b) {
  await fs.mkdir(PIECES, { recursive: true }); const tmp = path.join(PIECES, `.${process.pid}-${serial++}`); await fs.writeFile(tmp, b); await fs.rename(tmp, path.join(PIECES, name));
  if (made++ % 100) return; // now and then the oldest go, over 1 GB
  let sum = 0; const all = await Promise.all((await fs.readdir(PIECES)).filter(f => f.endsWith('.mp4')).map(async f => { const p = path.join(PIECES, f), s = await fs.stat(p); return { p, size: s.size, at: s.mtimeMs }; }));
  for (const x of all.sort((a, b) => b.at - a.at)) if ((sum += x.size) > 1e9) await fs.rm(x.p, { force: true });
}
let ffmpeg, cutting = 0, serial = 0; const queued = [];
export async function piece(name) {
  const m = /^([\w-]+)\.(\d{1,5})-(\d{1,5})(s?)\.mp4$/.exec(name), a = +m?.[2], b = +m?.[3];
  if (!m || b <= a || b - a > 360) throw refuse(404, 'There is no such piece');
  const src = path.join(WEB, 'data/media', m[1] + '.mp4'), tmp = path.join(os.tmpdir(), `piece-${process.pid}-${serial++}.mp4`);
  await fs.access(src);
  const old = m[4] && await fs.readFile(path.join(PIECES, name)).catch(() => null); if (old) return old;
  if (cutting >= 4) await new Promise(r => queued.push(r)); else cutting++;
  try {
    ffmpeg ??= run(PYTHON, ['-c', 'import imageio_ffmpeg as i; print(i.get_ffmpeg_exe())']);
    await run(await ffmpeg, ['-v', 'error', '-nostdin', '-y', '-ss', String(a / 3 + (m[4] ? 0 : .01)), '-i', src, '-t', String((b - a) / 3), ...(m[4] ? ['-vf', 'scale=640:360', '-c:v', 'h264_videotoolbox', '-b:v', '450k', '-g', '15', '-bf', '0', '-c:a', 'aac', '-b:a', '56k'] : ['-c', 'copy', '-avoid_negative_ts', 'make_zero']), '-movflags', '+faststart', tmp]);
    const data = await fs.readFile(tmp); if (m[4]) await keep(name, data).catch(e => console.error(e)); return data;
  } finally { const next = queued.shift(); if (next) next(); else cutting--; fs.unlink(tmp).catch(() => {}); }
}
