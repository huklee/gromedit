// Plays a cut list without rendering it: two stacked players take turns, so the next cut is already standing at its first frame.
// An approximation of gromedit/render.py: no stabilising, no loudness levelling.
import * as O from './ops.js';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const url = p => new URL(p, location.href).href;
export const lib = new Map();
export const still = c => !!c.freeze || lib.get(c.src)?.kind === 'photo';
export const media = (it, ext) => url(`data/media/${it.v}.${ext}`);
export const state = { clips: [], S: [0], plan: [], t: 0, i: 0, playing: false, ready: false, loaded: 0, base: .35, onframe: () => {}, onstate: () => {}, onload: () => {} };
const st = state;

export function load(clips) { st.clips = clips; st.S = O.starts(clips); st.plan = O.music(clips); st.t = Math.min(st.t, st.S.at(-1)); }
export const cutAt = t => { let a = 0, b = st.clips.length - 1; while (a < b) { const m = (a + b + 1) >> 1; st.S[m] <= t + 1e-4 ? a = m : b = m - 1; } return a; };

/* ---------- pieces: only the seconds a cut uses, fetched ahead and kept in memory ----------
   The whole edit is fetched when it opens, in the order it plays. What a later edit adds is fetched behind it.
   Opening the whole source at every cut costs several round trips, which a phone on the road feels as a stop at each cut. */
const light = matchMedia('(max-width: 899px), (max-height: 500px)').matches ? 's' : ''; // a phone gets 360p pieces, a third of the size
const ROOM = 9e7 /* for pieces the edit no longer uses */, pieces = new Map(), fails = new Map(); let wanted = [], fetching = 0;
function piece(c) { // thirds of a second, where the key frames are
  const it = lib.get(c.src); if (it.kind === 'photo') return { key: it.v, url: media(it, 'jpg') };
  const a = Math.floor(c.in * 3 + 1e-6), b = Math.max(a + 1, Math.ceil(Math.min(c.freeze ? c.in + .1 : c.out, it.seconds) * 3 - 1e-6) + 1);
  return { key: `${it.v}.${a}-${b}`, url: url(`piece/${it.v}.${a}-${b}${light}.mp4`), from: a / 3 - (light ? 0 : .012), // a copied piece starts a little late
     to: b / 3 };
}
let groups = [], began = 0;
function prefetch() { // in the order of the film, from here to the end, then the rest
  groups = st.clips.map((c, i) => [piece(c), ...(c.sfx || []).map(x => effect(x[1])), ...st.plan.filter(p => p.a < st.S[i + 1] && p.b > st.S[i] && (i === st.i || p.a >= st.S[i])).map(p => tune(p.key)), ...(i === st.i ? FONTS : [])]);
  wanted = [...groups.slice(st.i), ...groups.slice(0, st.i)].flat().concat(st.clips.map(c => lib.get(c.src)).filter(it => it.kind !== 'photo').map(it => file(it.v + '.jpg')));
  began ||= performance.now(); report(); pump();
}
const file = path => ({ key: path, url: url('data/media/' + path) }), tune = key => file(`music/${key}.m4a`), effect = name => file(`sfx/${name}.wav`);
const near = p => pieces.get(p.key)?.url || p.url;
const FONTS = ['Jua-Regular', 'BlackHanSans-Regular'].map(f => file(`fonts/${f}.woff`)); // these and the film strips are used by the style sheet, from the browser's cache
// playing may begin when what is here lasts until the rest has come, at two thirds of the speed so far: a slow line waits longer, but nothing stops half way
function report() {
  if (st.ready || !groups.length) return;
  const here = k => pieces.get(k)?.url || fails.get(k) >= 3; // given up: played from the server, so one bad file cannot block the rest
  let n = st.i; while (n < groups.length && groups[n].every(p => here(p.key))) n++;
  const ahead = Math.max(0, st.S[n] - st.t), left = st.S.at(-1) - st.t, speed = ahead / (performance.now() - began) * 1000, need = Math.max(Math.min(6, left), left * (1 - speed / 1.5));
  st.ready = n === groups.length || ahead >= need; st.loaded = st.ready ? 1 : Math.min(.99, ahead / need);
  if (st.ready && !bg.key && st.plan[0]) { const p = st.plan.find(p => st.t >= p.a && st.t < p.b) || st.plan[0]; bg.key = p.key; bg.src = near(tune(p.key)); } // opened before the tap
  st.onload();
}
async function pump() {
  if (fetching >= 5) return; // one of the six connections stays free for saving
  const p = wanted.find(p => !pieces.has(p.key)); if (!p) return;
  const e = { size: 0, used: performance.now() }; pieces.set(p.key, e); fetching++; pump();
  try { const r = await fetch(p.url); if (!r.ok) throw new Error(r.status); const b = await r.blob(); e.size = b.size; e.url = URL.createObjectURL(b); }
  catch { e.bad = true; fails.set(p.key, (fails.get(p.key) || 0) + 1); setTimeout(() => { pieces.delete(p.key); if (fails.get(p.key) < 3) pump(); }, 5000); } // shown from the whole copy meanwhile
  fetching--; layers.forEach(L => { if (L.waits === p.key) { aim(L, L.c, L.sec); if (st.playing && L === front) start(L); } });
  let sum = 0; const keep = new Set([...wanted.map(p => p.key), ...layers.map(L => L.file)]);
  for (const [k, x] of [...pieces].sort((a, b) => b[1].used - a[1].used)) if (!keep.has(k) && (sum += x.size) > ROOM && x.url) { URL.revokeObjectURL(x.url); pieces.delete(k); }
  report(); pump();
}

const layers = [...document.querySelectorAll('.layer')].map(el => ({ el, zoom: el.querySelector('.zoom'), v: el.querySelector('video'), img: el.querySelector('img'), hold: el.querySelector('.hold'), want: null, c: null, from: 0 }));
let [front, back] = layers;
// a seek asked for during another seek waits, so scrubbing always ends on the last asked frame
function settle(L) { if (L.want === null || L.v.readyState < 1 || L.v.seeking) return; const w = L.want; L.want = null; if (Math.abs(L.v.currentTime - w) > .012) L.v.currentTime = w; }
for (const L of layers) for (const e of ['loadedmetadata', 'seeked']) L.v.addEventListener(e, () => settle(L));
for (const L of layers) for (const e of ['loadeddata', 'seeked']) L.v.addEventListener(e, () => { if (!L.waits && L.want === null && !L.v.seeking) L.hold.hidden = true; });
function open(L, key, src, from) { if (L.file === key) return; L.file = key; L.from = from; L.want = null; L.v.src = src; }
function aim(L, c, sec, anywhere) { // anywhere: the edge being trimmed may lie outside the piece, so look into the whole copy
  const it = lib.get(c.src), p = piece(c), e = pieces.get(p.key), photo = it.kind === 'photo';
  Object.assign(L, { c, sec, waits: null }); if (e) e.used = performance.now();
  L.el.classList.toggle('photo', photo);
  if (photo) { if (e?.url || e?.bad) { const u = e.url || p.url; if (L.img.src !== u) L.img.src = u; } else L.waits = p.key; }
  else if (L.file === it.v && (anywhere || !e?.url)) L.from = 0;
  else if (e?.url && !anywhere) open(L, p.key, e.url, p.from);
  else if (anywhere || e?.bad) open(L, it.v, media(it, 'mp4'), 0);
  else L.waits = p.key;
  if (L.waits) { L.v.pause(); if (!e) { wanted = [p, ...wanted]; pump(); } hold(L, it, sec); return; }
  if (photo) return void (L.hold.hidden = true);
  L.want = Math.max(0, sec - L.from) + .012; settle(L); if (L.v.readyState < 2) hold(L, it, sec); else L.hold.hidden = true;
}
// until the picture arrives: the same moment from the film strip, blurred, instead of the previous cut or black
function hold(L, it, sec) {
  if (it.kind === 'photo') { L.hold.hidden = true; return; }
  const f = Math.max(0, Math.min((it.frames || 1) - 1, Math.floor(sec))), rows = Math.ceil((it.frames || 1) / 10);
  L.hold.hidden = false; L.hold.style.cssText = `background-image:url(${media(it, 'jpg')});background-size:1000% ${rows * 100}%;background-position:${f % 10 / 9 * 100}% ${rows > 1 ? Math.floor(f / 10) / (rows - 1) * 100 : 0}%`;
}
function look(L, local) {
  const c = L.c, p = c.push ? 1 + c.push * Math.min(1, local / O.len(c)) : 1, last = st.i === st.clips.length - 1;
  L.el.style.transform = p > 1 ? `scale(${p})` : '';
  L.zoom.style.transform = c.zoom > 1 ? `scale(${c.zoom})` : ''; L.zoom.style.transformOrigin = `${(c.focus ?? .5) * 100}% ${(c.zoom_y ?? .4) * 100}%`;
  L.v.style.transform = L.img.style.transform = L.hold.style.transform = c.rotate === 180 ? 'rotate(180deg)' : '';
  L.el.style.filter = `${c.gamma ? `brightness(${1 + (c.gamma - 1) * .7})` : ''}${c.freeze ? ' grayscale(.75) contrast(1.08)' : ''}`.trim();
  L.el.style.opacity = last ? Math.min(1, Math.max(0, (O.len(c) - local) / .6 + (st.playing ? 0 : .15))) : 1;
}
const swap = () => { [front, back] = [back, front]; front.el.classList.add('on'); back.el.classList.remove('on'); back.v.pause(); };

/* ---------- captions, drawn like gromedit/render.py draws them ---------- */
let drawn = '';
const pen = document.createElement('canvas').getContext('2d');
function cover(c) { // gromedit/render.py heading()
  const lines = c.title.split('\n'), n = parseInt((c.title_color || '0xFFE14D').slice(2), 16), light = .299 * (n >> 16) + .587 * (n >> 8 & 255) + .114 * (n & 255) > 140;
  pen.font = `900 230px ${getComputedStyle($('#cap')).fontFamily}`;
  const size = 230 * Math.min(1, 1720 / Math.max(1, ...lines.map(x => pen.measureText(x).width)));
  return { title: `--s:${size / 10.8}cqh`, subtitle: `bottom:${(90 + size * (1.153 + 1.2 * (lines.length - 1))) / 10.8}cqh;background:#${(n + 0x1000000).toString(16).slice(1)};color:${light ? '#1b1b22' : '#fff'}` };
}
export function captions(c, local) {
  const hue = x => /^0x[0-9a-f]{6}$/i.test(x || '') ? '#' + x.slice(2) : '#fff', b = (cls, text, more = '') => `<b class="${cls}" style="${more}">${esc(text)}</b>`;
  const top = c.title ? cover(c) : {};
  let h = (c.tag ? b('tag', c.tag) : '') + (c.hud ? b('hud', c.hud) : '');
  for (const x of O.texts(c)) if (local >= x.a - .001 && local < x.b) h += b(x.kind + (x.kind === 'note' && c.subs ? ' up' : ''), x.text, x.kind === 'subs' ? `color:${hue(x.color)}` : x.kind === 'pop' ? `--s:${Math.min(118, 1700 / Math.max(1, x.text.length)) / 10.8}cqh` : top[x.kind]);
  if (h !== drawn) { drawn = h; $('#cap').innerHTML = h; }
}
export const tooWide = () => [...$('#cap').children].some(e => e.offsetWidth > $('#screen').clientWidth);

/* ---------- sound ---------- */
let ctx = null, bgGain;
const bg = new Audio(), sounds = {}; bg.loop = true; bg.preload = 'auto';
// phones let a page play sound only from inside a tap: every player is started once in the first one
export function unlock() {
  if (ctx) { if (ctx.state !== 'running') ctx.resume(); return; }
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  ctx = new AudioContext(); ctx.resume(); // iPhones ignore video.volume, a gain node works everywhere
  const film = st.clips.find(c => !still(c));
  for (const L of layers) {
    if (!L.v.src && film) { const p = piece(film); L.file = p.key; L.from = p.from; L.v.src = near(p); }
    L.gain = ctx.createGain(); ctx.createMediaElementSource(L.v).connect(L.gain).connect(ctx.destination); L.gain.gain.value = 0;
    L.v.play().then(() => { if (!st.playing || L !== front || still(L.c)) L.v.pause(); }).catch(() => {});
  }
  bgGain = ctx.createGain(); ctx.createMediaElementSource(bg).connect(bgGain).connect(ctx.destination); bgGain.gain.value = 0;
  if (st.plan[0]) { if (!bg.key) { bg.key = st.plan[0].key; bg.src = near(tune(bg.key)); } bg.play().then(() => { if (!st.playing) bg.pause(); }).catch(() => {}); }
}
export async function sound(name) {
  if (!ctx) return;
  const buf = await (sounds[name] ??= fetch(near(effect(name))).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).catch(() => { delete sounds[name]; }));
  if (!buf) return;
  const s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination); s.start();
}
function music(force) {
  const p = st.plan.find(p => st.t >= p.a && st.t < p.b);
  if (!p || !st.playing || !ctx) return bg.pause();
  if (bg.key !== p.key) { bg.key = p.key; bg.src = near(tune(p.key)); force = true; }
  if (bg.readyState >= 1) { const want = (p.off + st.t - p.a) % bg.duration; if ((force || Math.abs(bg.currentTime - want) > .35) && !bg.seeking) bg.currentTime = want; }
  if (bg.paused) bg.play().catch(() => {});
  bgGain.gain.setTargetAtTime(st.clips[st.i].music ?? st.base, ctx.currentTime, .1);
}

/* ---------- time ---------- */
const srcAt = (c, local) => c.freeze ? c.in : c.in + local * (c.speed || 1);
export function show(t) { // stand still at t
  st.t = Math.max(0, Math.min(st.S.at(-1) - 1 / O.FPS, t)); st.i = cutAt(st.t);
  const c = st.clips[st.i], local = st.t - st.S[st.i];
  prefetch(); if (back.c === c && front.c !== c) swap();
  aim(front, c, srcAt(c, local)); look(front, local); front.el.classList.add('on'); captions(c, local); st.onframe();
}
export function peek(c, sec) { aim(front, c, sec, true); look(front, 0); captions(c, Math.max(0, (sec - c.in) / (c.speed || 1))); } // one source frame, while a cut is being trimmed
export function redraw() { const c = st.clips[st.i]; if (c) { front.c = c; look(front, st.t - st.S[st.i]); captions(c, st.t - st.S[st.i]); } }

let raf = 0, clock = 0, local = 0, stuck = 0;
function start(L) {
  const c = L.c;
  if (ctx) L.gain.gain.value = still(c) ? 0 : (c.gain ?? 1) * (c.subs ? 1.5 : 1);
  if (still(c) || L.waits) return L.v.pause();
  L.v.playbackRate = L.v.defaultPlaybackRate = c.speed || 1; L.v.play().catch(e => { if (e.name === 'NotAllowedError') pause(); });
}
const ready = () => { prefetch(); const n = st.clips[st.i + 1]; if (n) aim(back, n, n.in); };
export function play() {
  if (st.playing || !st.ready) return;
  unlock();
  if (st.t >= st.S.at(-1) - .1) show(0);
  st.playing = true; local = st.t - st.S[st.i]; clock = performance.now(); stuck = 0;
  start(front); ready(); music(true); st.onstate(); raf = requestAnimationFrame(tick);
}
export function pause() {
  if (!st.playing) return;
  st.playing = false; cancelAnimationFrame(raf); front.v.pause(); bg.pause(); $('#wait').hidden = true; st.onstate(); show(st.t);
}
function tick(now) {
  const L = front, c = L.c, d = O.len(c), dt = Math.min(.1, (now - clock) / 1000), before = local; clock = now;
  const live = !L.waits && (still(c) || L.v.ended || (L.v.readyState >= 2 && !L.v.seeking && L.want === null && !L.v.paused));
  if (!live) { // the picture is not here yet: the music waits too
    stuck += dt; if (stuck > .25) { bg.pause(); $('#wait').hidden = false; } raf = requestAnimationFrame(tick); return;
  }
  if (stuck > .25) $('#wait').hidden = true;
  stuck = 0;
  local = still(c) || L.v.ended ? local + dt : Math.max(local, (L.v.currentTime + L.from - c.in) / (c.speed || 1));
  c.sfx?.forEach(([a, name]) => { if (a < local && (a >= before || (before === 0 && a <= 0))) sound(name); });
  if (local >= d - .004) {
    if (st.i + 1 >= st.clips.length) { st.t = st.S.at(-1); return pause(); }
    st.i++; local = 0; const n = st.clips[st.i];
    if (back.c !== n) aim(back, n, n.in);
    swap(); start(front); ready();
  }
  st.t = st.S[st.i] + Math.min(local, O.len(front.c)); look(front, local); captions(front.c, local); music(); st.onframe();
  raf = requestAnimationFrame(tick);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
