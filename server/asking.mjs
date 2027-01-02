// Is the Claude thread waiting for the user? Read from the list of threads of the bridge, and from the last answer in the transcript.
import { promises as fs } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { BRIDGE } from './config.mjs';
import { thread } from './relay.mjs';

const get = url => new Promise((ok, no) => { // its certificate is for the name on the tailnet, and this never leaves the computer
  const local = ['127.0.0.1', 'localhost'].includes(new URL(url).hostname);
  (url.startsWith('https:') ? https : http).get(url, { rejectUnauthorized: !local, timeout: 2000 }, r => {
    let b = ''; r.setEncoding('utf8').on('data', x => { b += x; }).on('end', () => { try { ok(JSON.parse(b)); } catch (e) { no(e); } }).on('error', no);
  }).on('timeout', function () { this.destroy(new Error('timeout')); }).on('error', no);
});
const wordsOf = m => typeof m?.content === 'string' ? m.content : (m?.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
async function lastWords(file) { // what Claude said last, '' when the user has spoken since
  const f = await fs.open(file);
  try {
    const { size } = await f.stat(), n = Math.min(size, 262144), { buffer } = await f.read(Buffer.alloc(n), 0, n, size - n);
    for (const line of buffer.toString('utf8').split('\n').reverse()) {
      let v; try { v = JSON.parse(line); } catch { continue; } // the first line is cut off
      if (v.isSidechain || v.isMeta || !['user', 'assistant'].includes(v.type)) continue;
      const s = wordsOf(v.message).trim(); if (s) return v.type === 'assistant' ? s : '';
    }
    return '';
  } finally { await f.close(); }
}
// shortcut: a question is one of the last three lines that ends a sentence with "?" or asks to be told. Another wording is missed, then the request just stays "in progress"
export const question = s => s.split('\n').map(x => x.replace(/[*`#>]/g, '').trim()).filter(Boolean).slice(-3).reverse().find(x => /[?？](?=[\s)]|$)|(알려|말해|골라|정해|답해|승인해)\s?(줘|주세요|주시면)|라고 (하시면|하면)|\blet me know\b/i.test(x))?.slice(0, 300);

let home = ''; // the project of the thread, which seldom changes
const find = async (id, project) => (await get(`${BRIDGE}/api/threads?project=${encodeURIComponent(project)}`)).find(t => t.id === id);
export async function asking() {
  const id = await thread(); if (!id) return null;
  let t = home && await find(id, home);
  if (!t) for (const p of await get(`${BRIDGE}/api/projects`)) if ((t = await find(id, p.id))) { home = p.id; break; }
  if (!t) return null;
  const link = { port: new URL(BRIDGE).port, thread: `${home}:${id}` };
  if (t.state === 'waiting') return { for: t.skip ? 'answer' : 'approval', ...link }; // without permission prompts only a question can wait
  if (t.state !== 'idle') return null;
  const text = question(await lastWords(path.join(os.homedir(), '.claude/projects', home, `${id}.jsonl`)));
  return text ? { for: 'answer', text, ...link } : null;
}
