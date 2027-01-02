#!/usr/bin/env node
// A stand-in for the aside browser: it plays the steps of gromedit/bin.py on a list in FAKE_PHOTOS { photos: [ids], bin: [ids], trouble, steps }
import { readFileSync, writeFileSync } from 'node:fs';
if (process.argv.includes('--close')) process.exit();
const f = process.env.FAKE_PHOTOS, s = JSON.parse(readFileSync(f)), arg = JSON.parse(/^const ARG = (.*);$/m.exec(readFileSync(0, 'utf8'))[1]);
let out; const here = arg.ids.filter(x => s.photos.includes(x));
if (arg.op === 'film') out = { films: Object.fromEntries(arg.ids.map(id => [id, { ok: true, id, seconds: 60, height: s.height || 1080 }])) };
else if (arg.op === 'bin') out = { found: arg.ids.filter(x => s.bin.includes(x)) };
else if (s.trouble && s.steps.some(x => x[0] === 'move')) out = { error: s.trouble };
else { out = { found: here }; s.photos = s.photos.filter(x => !here.includes(x)); if (!s.lose) s.bin.push(...here); }
s.steps.push([arg.op, arg.ids.length, arg.day]); writeFileSync(f, JSON.stringify(s)); await new Promise(r => setTimeout(r, s.slow || 0));
console.log(JSON.stringify({ sessionId: 'x', run: { content: [{ type: 'text', text: `RESULT ${JSON.stringify(out)}` }], error: null } }));
