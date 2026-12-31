// Making the finished film, one at a time, with gromedit/render.py.
import { spawn } from 'node:child_process';
import { DIR, PYTHON } from './config.mjs';
import { refuse } from './util.mjs';

let job = null, child = null;
export function render(id) {
  if (child) throw refuse(409, ['Film {0} is being made', job.id]);
  const j = job = { id, state: 'run', done: 0, total: 0 };
  let tail = '';
  child = spawn(PYTHON, ['-m', 'gromedit.project', 'render', id], { cwd: DIR, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); // own group, so a cancel also stops its ffmpegs
  const see = b => { tail = (tail + b).slice(-2000); const m = [...tail.matchAll(/PROGRESS (\d+)\/(\d+)/g)].at(-1); if (m) { j.done = +m[1]; j.total = +m[2]; } };
  child.stdout.on('data', see); child.stderr.on('data', see);
  child.on('error', e => { child = null; j.state = 'fail'; j.error = e.message; });
  child.on('close', code => { child = null; if (j.state === 'run') { j.state = code === 0 ? 'done' : 'fail'; if (code !== 0) j.error = tail.replace(/PROGRESS.*\n/g, '').trim().split('\n').at(-1).replaceAll(DIR, '').slice(-300); } });
  return j;
}
export const current = () => job;
export const rendering = () => child && job.id; // the film being made right now
export function stop() { if (child) { job.state = 'stop'; process.kill(-child.pid); } }
