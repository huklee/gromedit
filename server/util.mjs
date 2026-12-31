// Small helpers for files, names, errors and programs.
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
export const read = async p => JSON.parse(await fs.readFile(p, 'utf8'));
export async function write(file, data) { const tmp = `${file}.${process.pid}.tmp`; await fs.writeFile(tmp, JSON.stringify(data, null, 1)); await fs.rename(tmp, file); }
export const there = p => fs.access(p).then(() => true, () => false);
export const refuse = (code, message, extra) => { const [text, ...args] = [message].flat(); return Object.assign(new Error(text), { code, extra, args }); }; // message: a sentence of ko.js, or [sentence, what goes into it]
export const plain = v => String(v ?? '').normalize('NFC').replace(/[\/\\:"`$\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '').trim(); // a name that is safe in a path and in a quoted command
export const unused = async (dir, name, ext = '') => { for (let n = 1; ; n++) { const p = path.join(dir, `${name}${n > 1 ? ` ${n}` : ''}${ext}`); if (!await there(p)) return p; } };
export const stamp = t => new Date(t - new Date(t).getTimezoneOffset() * 6e4).toISOString().slice(0, 19);
export const run = (cmd, args, more) => new Promise((ok, no) => { let out = ''; const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'], ...more }); p.stdout.on('data', b => { out += b; }); p.on('error', no); p.on('close', code => code === 0 ? ok(out.trim()) : no(new Error(`${path.basename(cmd)} ${code}`))); });

let queue = Promise.resolve(); // one save at a time, so two saves cannot pass the revision check together
export const inLine = f => queue = queue.catch(() => {}).then(f);
