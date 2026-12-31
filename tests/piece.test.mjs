// node --test tests/piece.test.mjs : cutting a piece for the preview, on a made-up video. The one for a phone is kept
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';

test('pieces are made, and those for a phone are kept', async t => {
  const root = path.join(import.meta.dirname, '..'), dir = mkdtempSync(path.join(os.tmpdir(), 'trip-')), port = 21000 + (process.pid + 13) % 20000, name = `test-${process.pid}`, src = path.join(root, `web/data/media/${name}.mp4`);
  const ff = execFileSync(path.join(root, '.venv/bin/python'), ['-c', 'import imageio_ffmpeg as i; print(i.get_ffmpeg_exe())'], { encoding: 'utf8' }).trim();
  t.after(() => { rmSync(src, { force: true }); rmSync(dir, { recursive: true }); });
  execFileSync(ff, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=960x540:r=30:d=3', '-f', 'lavfi', '-i', 'sine=d=3', '-shortest', '-c:v', 'h264_videotoolbox', '-g', '10', '-c:a', 'aac', src]);
  const app = spawn(process.execPath, [path.join(root, 'server/index.mjs')], { env: { ...process.env, PORT: port, TRIP_PROJECTS: dir, TRIP_PIECES: path.join(dir, 'pieces') } }); t.after(() => app.kill()); await once(app.stdout, 'data');
  const get = async n => { const r = await fetch(`http://127.0.0.1:${port}/piece/${n}.mp4`); return [r.status, (await r.arrayBuffer()).byteLength]; };
  const [code, size] = await get(`${name}.1-4`); assert.equal(code, 200); assert.ok(size > 1000); assert.ok(!existsSync(path.join(dir, 'pieces')));
  const small = await get(`${name}.1-4s`); assert.equal(small[0], 200); assert.deepEqual(readdirSync(path.join(dir, 'pieces')), [`${name}.1-4s.mp4`]);
  assert.deepEqual(await get(`${name}.1-4s`), small); assert.equal((await get(`${name}.4-1s`))[0], 404); assert.equal((await get('none.1-4s'))[0], 404);
});
