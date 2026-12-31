// The Claude thread, and passing a request on to it through the bridge's local relay, which refuses browsers.
import { promises as fs } from 'node:fs';
import { PROJECTS, RELAY, THREAD } from './config.mjs';
import { edit, project } from './requests.mjs';
import { refuse, stamp } from './util.mjs';

export const thread = () => fs.readFile(THREAD, 'utf8').catch(e => { if (e.code === 'ENOENT') return ''; throw e; });
export async function setThread(v) {
  const id = typeof v === 'string' ? v.trim().split(/[:/#]|%3A/i).pop() : null; // a pasted link ends with the id
  if (id === null || !/^[A-Za-z0-9-]{0,255}$/.test(id)) throw refuse(400, 'A thread ID can only have letters, numbers and -');
  await fs.mkdir(PROJECTS, { recursive: true }); await fs.writeFile(THREAD, id);
  return { thread: id };
}
export async function relay(text, ask) {
  if (ask && !(/^(\d{1,4}|new|free|scan)$/.test(ask.id) && /^[a-z0-9]{1,20}$/.test(ask.key) && typeof ask.text === 'string' && ask.text.length <= 4000)) throw refuse(400, 'The request is not valid');
  if (ask) await project(ask.id);
  if (typeof text !== 'string' || !text.trim() || text.length > 3e5) throw refuse(400, 'The request is empty or too long');
  const id = await thread();
  if (!id) throw refuse(428, 'Please enter the Claude thread ID first');
  let r, said;
  try { r = await fetch(RELAY, { method: 'POST', body: JSON.stringify({ id, text }), signal: AbortSignal.timeout(20000) }); said = await r.text(); }
  catch (e) { throw refuse(502, e.name === 'TimeoutError' ? 'No answer in time. It may have arrived, so check the thread first' : 'Could not reach the Claude bridge. Please check that it is running'); }
  if (r.ok) return { ok: true, ...(ask && await edit(ask.id, l => l.push({ key: ask.key, at: stamp(Date.now()), text: ask.text }))) };
  if (/unknown thread/.test(said)) throw refuse(409, 'That thread was not found. Check the ID, and that the thread has been used in the bridge at least once');
  if (r.status === 404) throw refuse(502, 'The running Claude bridge has no relay. Please update the bridge');
  throw refuse(502, ['The Claude bridge refused it ({0}): {1}', r.status, said.slice(0, 200)]);
}
