// Where one film is kept.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { OUT, PROJECTS } from './config.mjs';
import { read } from './util.mjs';

export const file = id => path.join(PROJECTS, `${id}.json`), past = id => path.join(PROJECTS, 'history', id);
export const exported = async id => (await read(path.join(OUT, `${id}.done.json`)).catch(() => ({}))).rev || 0;
export const versions = async id => (await fs.readdir(past(id)).catch(() => [])).filter(f => /^\d+\.json$/.test(f)).sort();
