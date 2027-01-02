// Loopback server for web/ (Range support is needed for video on iPhone) and for the edits in projects/. Reached through tailscale serve.
// It writes only uploaded photos and videos (out/uploads/), uploaded songs (out/music/), projects/<id>.json, their history, what to keep of a trip (projects/trips/), the requests to Claude (projects/asks/) and the Claude thread id, and starts only `.venv/bin/python -m gromedit.project render <id>`, `gromedit.keep prepare <trip>` and, after the user confirmed on keep.html, `gromedit.bin <trip>`, which moves photos to the bin of Google Photos. A deleted video goes to the Trash of this Mac.
// It also passes requests on to that Claude thread through the bridge's local relay, which refuses browsers.
// config.mjs has the places, api.mjs the addresses; one file for each thing they do.
import http from 'node:http';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import i18n from '../web/js/i18n.js';
import { api } from './api.mjs';
import { OUT, PORT, WEB } from './config.mjs';
import { piece } from './pieces.mjs';
import { preview } from './preview.mjs';
import { storage } from './storage.mjs';

const TYPE = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff': 'font/woff', '.mp4': 'video/mp4', '.m4a': 'audio/mp4', '.wav': 'audio/wav' };

http.createServer({ requestTimeout: 0 }, async (req, res) => { // a long video from a phone takes more than the usual five minutes
  const end = (code, head = {}) => res.writeHead(code, head).end();
  const json = (code, data) => res.writeHead(code, { 'Content-Type': TYPE['.json'], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(JSON.stringify(data));
  let isApi = false;
  const lang = /(?:^|; )lang=(\w+)/.exec(req.headers.cookie || '')?.[1], say = (s, ...a) => i18n.tell(lang, s, ...a); // the page keeps its language in this cookie
  try {
    const name = decodeURIComponent(req.url.split('?')[0]), host = req.headers.host || '';
    isApi = name.startsWith('/api/');
    if (!/^(localhost|127\.0\.0\.1|[\w-]+\.[\w-]+\.ts\.net)(:\d+)?$/.test(host)) return end(403); // a foreign name pointed at this address
    if (isApi) {
      // another website open in the same browser must not be able to change an edit
      if (req.method !== 'GET' && (!req.headers.origin || new URL(req.headers.origin).host !== host || req.headers['content-type'] !== (req.method === 'PUT' && /^\/api\/(uploads|music)\//.test(name) ? 'application/octet-stream' : 'application/json'))) return json(403, { error: say('Only this page can change things') });
      return json(200, await api(req, name));
    }
    if (!['GET', 'HEAD'].includes(req.method)) return end(405);
    if (name === '/storage.json') return json(200, await storage());
    if (name.startsWith('/piece/')) { const b = await piece(name.slice(7)); return res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': b.length, 'Cache-Control': 'max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }).end(b); }
    const target = name.startsWith('/data/samples/') ? path.join(OUT, name.slice(14)) : path.join(WEB, name.endsWith('/') ? name + 'index.html' : name);
    if (!(target.startsWith(WEB + path.sep) || target.startsWith(OUT + path.sep)) || !TYPE[path.extname(target)]) return end(404);
    const { size } = await fs.stat(target);
    const head = { 'Content-Type': TYPE[path.extname(target)], 'Accept-Ranges': 'bytes', 'Cache-Control': /^\/data\/(media|keep)\/[^/]+\.(jpg|mp4)$/.test(name) ? 'max-age=31536000, immutable' : 'no-cache', 'X-Content-Type-Options': 'nosniff' };
    const film = name === '/editor.html' && /[?&]v=(\d{1,4})(&|$)/.exec(req.url)?.[1], made = film && await preview(film, `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${host}`).catch(() => null); // without it the page says itself what is wrong
    const zip = /^(text|application\/json)/.test(head['Content-Type']) && /gzip/.test(req.headers['accept-encoding'] || '');
    if (zip || made) {
      const text = made || await fs.readFile(target), b = zip ? gzipSync(text) : Buffer.from(text);
      return res.writeHead(200, { 'Content-Type': head['Content-Type'], 'Cache-Control': head['Cache-Control'], 'X-Content-Type-Options': 'nosniff', ...(zip && { 'Content-Encoding': 'gzip' }), Vary: 'Accept-Encoding', 'Content-Length': b.length }).end(req.method === 'HEAD' ? undefined : b);
    }
    let start = 0, stop = size - 1, code = 200;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      start = m[1] ? +m[1] : Math.max(0, size - +m[2]);
      if (m[1] && m[2]) stop = Math.min(+m[2], stop);
      if (start > stop) return end(416, { 'Content-Range': `bytes */${size}` });
      code = 206; head['Content-Range'] = `bytes ${start}-${stop}/${size}`;
    }
    res.writeHead(code, { ...head, 'Content-Length': stop - start + 1 });
    if (req.method === 'HEAD' || !size) return res.end();
    const s = createReadStream(target, { start, end: stop }).on('error', () => res.destroy());
    res.on('close', () => s.destroy()); // scrubbing drops hundreds of requests half way
    s.pipe(res);
  } catch (e) {
    const code = typeof e.code === 'number' ? e.code : e.code === 'ENOENT' ? 404 : isApi ? 500 : 400;
    if (code === 500) console.error(e);
    if (res.headersSent) res.destroy(); else if (isApi) json(code, { error: code === 500 ? say('Something went wrong on the server') : e.code === 'ENOENT' ? say('Not found') : say(e.message, ...e.args || []), ...e.extra }); else end(code);
  }
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT}`));
