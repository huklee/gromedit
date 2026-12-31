// The editor. projects/<id>.json on the server is the edit; this page changes a copy and saves it back a moment after every change.
import * as O from './ops.js';
import * as pl from './player.js';
import { $, $$, clamp, clock, esc, recall, store } from './dom.js';
import { icon } from './icons.js';
const { lib, still, media, url } = pl, st = pl.state;
const wide = matchMedia('(min-width: 900px) and (min-height: 501px)');
$$('[data-i]').forEach(b => { b.innerHTML = icon(b.dataset.i); });

/* ---------- the edit, undo and saving ---------- */
let P = null, all = [], clips = [], base = null, baseLabel = '', undo = [], redo = [], sel = null, panel = null, view = 'edit', pps = 60, LIB = null;
const idx = id => clips.findIndex(c => c.id === id), item = c => lib.get(c.src), cur = () => clips[st.i];
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

async function api(path, method = 'GET', body) {
  const r = await fetch('api/' + path, { method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || T('Server error {0}', r.status)), { status: r.status });
  return d;
}
function use(next) { clips = next; pl.load(clips); if (sel && !valid(sel)) { sel = null; panel = null; } }
function valid(s) {
  const c = clips[idx(s.id)];
  return !!c && (s.type === 'cut' || (s.type === 'text' ? O.WHOLE.includes(s.kind) ? c[s.kind] !== undefined : !!c[s.kind]?.[s.k] : s.type === 'sound' ? !!c.sfx?.[s.k] : !!c.bgm));
}
// draft: while something is dragged or typed. done() turns the whole drag into one undo step
function draft(label, next) { base ??= clips; baseLabel = label; use(next); pl.redraw(); drawTL(); }
function done() {
  if (!base) return;
  const old = base; base = null; const next = O.dropEmpty(clips); use(next);
  if (!same(old, next)) { undo.push(old); redo = []; changed(baseLabel); }
}
function commit(label, make, after) { // make: (clips now) -> clips
  pl.pause(); done();
  const next = make(clips);
  if (next === clips) return false;
  undo.push(clips); redo = []; use(next); changed(label); after?.(); refresh();
  return true;
}
function step(from, to, label) { pl.pause(); done(); if (!from.length) return; to.push(clips); use(from.pop()); changed(label); refresh(); }

let dirty = new Set(), saving = false, timer = 0;
const say = (t, bad) => { $('#saved').textContent = t; $('#saved').classList.toggle('bad', !!bad); };
function changed(label) {
  if (undo.length > 100) undo.shift();
  dirty.add(label); say(T('Saving')); buttons();
  clearTimeout(timer); timer = setTimeout(save, 500);
}
const keep = () => store('draft:' + P.id, JSON.stringify({ rev: P.rev, clips: O.dropEmpty(clips), memo: P.memo || '' })); // survives a closed tab or a lost connection
async function save() {
  if (saving || !dirty.size || $('#sheet').dataset.kind === 'conflict') return;
  saving = true; keep();
  const what = [...dirty], p = P, sent = { clips: O.dropEmpty(clips), memo: P.memo || '' }; dirty = new Set();
  try {
    try { p.rev = (await api('projects/' + p.id, 'PUT', { rev: p.rev, ...sent, what: what.join(', ').slice(0, 200) })).rev; } catch (e) {
      // the last save may have arrived although its answer got lost: then the server already holds exactly this
      const there = e.status === 409 && await api('projects/' + p.id);
      if (!there || !same(there.clips, JSON.parse(JSON.stringify(sent.clips))) || (there.memo || '') !== sent.memo) throw e;
      p.rev = there.rev;
    }
    say(dirty.size ? T('Saving') : T('Saved')); if (!dirty.size) { store('draft:' + P.id, null); keepUndo(); }
  } catch (e) {
    what.forEach(w => dirty.add(w));
    if (e.status === 409) conflict(); else if (e.status === 400) say(e.message, true); else { say(T('Waiting for the connection'), true); clearTimeout(timer); timer = setTimeout(save, 4000); }
    saving = false; return;
  }
  saving = false;
  if (dirty.size) { clearTimeout(timer); timer = setTimeout(save, 300); }
}
// undo steps of the film worked on last also survive a reload, as many as fit
function keepUndo() { for (let n = Math.min(20, undo.length); n > 0; n = n >> 1) if (store('undo', JSON.stringify({ id: P.id, rev: P.rev, undo: undo.slice(-n) }))) return; store('undo', null); }
const remember = () => P && store('ui:' + P.id, JSON.stringify({ t: st.t, pps, view }));
async function pull(note) { // take what is on the server
  const p = await api('projects/' + P.id); P = p; undo.push(clips); redo = []; use(p.clips); dirty.clear(); store('draft:' + P.id, null); say(note); refresh();
}
let asking = false; // a request was being written when the question came up
function conflict() {
  const s = $('#sheet'); if (s.open && s.dataset.kind === 'conflict') return; // already asking; poll() comes here again
  pl.pause(); asking = s.open && s.dataset.kind === 'ask';
  sheet('conflict', T('It was changed somewhere else first'), `<p>${T('Another device or Claude changed film {0}. Which one do you want to use?', P.id)}</p><div class="acts"><button type="button" data-do="theirs">${T('Use the other one')}</button><button type="button" data-do="mine" class="main">${T('Overwrite with mine')}</button></div>`);
}
let aiNow = null;
function drawAI(next) {
  if (next) { if (aiNow && next.unseen > aiNow.unseen) say(T('Claude finished the changes')); aiNow = next; }
  const { run, unseen } = aiNow || { run: 0, unseen: 0 }, h = $('#hist'), t = $('#tools [data-act=ask] :is(svg, .spin)');
  h.innerHTML = (run ? '<span class="spin"></span>' : icon('hist')) + (unseen ? '<span class="dot"></span>' : '');
  h.setAttribute('aria-label', run ? T('Changes, Claude is working') : unseen ? T('Changes, new ones to see') : T('Changes'));
  if (t) t.outerHTML = run ? '<span class="spin"></span>' : icon('chat');
}
// one list, newest first: what Claude was asked and did, and what was edited by hand
async function showChanges() {
  const { asks, log } = await api(`projects/${P.id}/changes`), when = s => s.slice(5, 16).replace('T', ' '), rows = [];
  let left = log.map(x => ({ ...x, what: x.what.split(', ').filter(w => inEnglish(w) !== 'Request note').map(w => T(w)).join(', ') })).filter(x => x.what);
  for (const a of asks) {
    const mine = x => x.by === 'claude' && x.at >= a.at && (!a.end || x.at <= a.end), did = left.filter(mine); left = left.filter(x => !mine(x));
    rows.push([a.end || a.at, `<li class="claude"><small>${when(a.end || a.at)} · Claude</small>${a.end ? `<b>${a.seen ? '' : '<span class="dot"></span>'}${esc(T(a.summary))}</b>` : a.late ? `<b>${T('No answer for a long time. Please check the Claude thread')}</b>` : `<b><span class="spin"></span>${T('Working on it')}</b>`}${a.text ? `<small>${esc(T('Request: {0}', a.text))}</small>` : ''}${did.length ? `<details><summary>${T('Details: {0}', did.length)}</summary>${did.map(x => `<p>${esc(x.what)}</p>`).join('')}</details>` : ''}</li>`]);
  }
  for (const x of left) rows.push([x.at, `<li class="${x.by === 'web' ? '' : 'claude'}"><small>${when(x.at)} · ${x.by === 'web' ? T('Edited here') : 'Claude'}</small><b>${esc(x.what)}</b></li>`]);
  rows.sort((a, b) => a[0] < b[0] ? 1 : -1);
  sheet('changes', T('Changes'), `<ul class="log">${rows.slice(0, 40).map(r => r[1]).join('') || `<li>${T('No changes yet.')}</li>`}</ul><div class="acts"><button type="button" data-do="versions">${T('Go back to an earlier version')}</button><button type="button" data-close>${T('Close')}</button></div>`);
  if (asks.some(a => a.end && !a.seen)) drawAI(await api(`projects/${P.id}/seen`, 'POST'));
}
$('#hist').onclick = () => { pl.pause(); done(); showChanges().catch(e => say(e.message, true)); };
let job = null, pollTimer = 0;
async function poll() {
  clearTimeout(pollTimer);
  try {
    if (!P || document.hidden || saving) return;
    const s = await api(`projects/${P.id}/state`), was = job?.state; job = s.job;
    if (!aiNow && s.ai.unseen) s.ai = await api(`projects/${P.id}/seen`, 'POST'); // opening the video is seeing what was done; the dot is for what finishes from now on
    drawAI(s.ai);
    if (s.exported !== P.exported) P.exported = s.exported;
    if (s.rev > P.rev && !saving) { if (dirty.size || base) conflict(); else await pull(T('Loaded the changes made somewhere else')); }
    exportButton(); if ($('#sheet').open && $('#sheet').dataset.kind === 'export' && (job?.state === 'run' || was !== job?.state)) { if (was === 'run' && job?.state === 'done') all = await (await fetch('data/samples/index.json', { cache: 'no-cache' })).json(); drawExport(); }
  } catch { /* the next poll tries again */ } finally { clearTimeout(pollTimer); pollTimer = setTimeout(poll, job?.state === 'run' ? 1000 : 8000); }
}

/* ---------- timeline ---------- */
const tl = $('#tl'), track = $('#track'), nodes = new Map();
const cell = (it, sec, W) => { const f = clamp(0, Math.floor(sec), (it.frames || 1) - 1); return it.kind === 'photo' ? 'background-size:cover;background-position:center' : `background-size:${W * 10}px auto;background-position:${-(f % 10) * W}px ${-Math.floor(f / 10) * W * 9 / 16}px`; };
const pct = (it, sec) => { const f = clamp(0, Math.floor(sec), (it.frames || 1) - 1), rows = Math.ceil((it.frames || 1) / 10); return `background-image:url(${media(it, 'jpg')});` + (it.kind === 'photo' ? 'background-size:cover;background-position:center' : `background-size:1000% ${rows * 100}%;background-position:${f % 10 / 9 * 100}% ${rows > 1 ? Math.floor(f / 10) / (rows - 1) * 100 : 0}%`); };
const px = v => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(v)), H = () => px('--H');
function film(c, n, w, h) {
  const it = item(c), W = h * 16 / 9, s = c.speed || 1; let x = '';
  for (let k = 0; k * W < w; k++) x += `<i style="width:${W}px;${cell(it, still(c) ? c.in : Math.min(c.out - .05, c.in + (k * W + Math.min(W, w - k * W) / 2) / pps * s), W)}"></i>`;
  let wave = '';
  if (!still(c) && it.peaks) { const p = it.peaks.slice(Math.floor(c.in * 10), Math.ceil(c.out * 10)); wave = `<svg viewBox="0 0 ${p.length} 9" preserveAspectRatio="none"><path d="M0 9${[...p].map((v, i) => `V${9 - v}H${i + 1}`).join('')}V9z"/></svg>`; }
  return `<div class="film" style="--sheet:url(${media(it, 'jpg')})">${x}</div>${wave}${w > 26 ? `<em>${n + 1}${c.speed && w > 60 ? ` · ${c.speed}x` : ''}${c.freeze && w > 60 ? ` · ${T('still')}` : ''}</em>` : ''}`;
}
const SOUND = { boing: T('Boing'), ding: T('Ding-dong'), dudung: T('Ta-dum'), fail: T('Fail'), minus: T('Minus'), pop: T('Pop'), scratch: T('Scratch'), shutter: T('Shutter'), tick: T('Tick'), twinkle: T('Twinkle'), whoosh: T('Whoosh') };
const tune = key => LIB.music.find(m => m.key === key)?.name || key;
const isSel = (type, id, kind, k) => sel?.type === type && sel.id === id && (type === 'cut' || type === 'bgm' || (sel.k === k && (type === 'sound' || sel.kind === kind)));
let mine = -1;
function drawTL() {
  if (tl.clientWidth === 0 || !clips.length) return;
  const half = tl.clientWidth / 2, x0 = st.t - (half + 300) / pps, x1 = st.t + (half + 300) / pps, S = st.S, h = H(), seen = new Set();
  track.style.width = S.at(-1) * pps + half * 2 + 'px';
  const put = (key, stamp, cls, a, b, html, label) => {
    if (b < x0 || a > x1) return;
    seen.add(key); let e = nodes.get(key);
    if (!e) { e = document.createElement('div'); e.dataset.key = key; track.append(e); nodes.set(key, e); }
    if (e.stamp !== stamp) { e.innerHTML = html(); e.stamp = stamp; if (label) { e.setAttribute('role', 'button'); e.setAttribute('aria-label', label); } }
    if (e.className !== cls) e.className = cls;
    const l = half + a * pps, w = Math.max(3, (b - a) * pps); if (e.l !== l) e.style.left = (e.l = l) + 'px'; if (e.w !== w) e.style.width = (e.w = w) + 'px';
  };
  const gap = [.5, 1, 2, 5, 10, 30, 60].find(g => g * pps >= 56) || 60;
  for (let t = Math.max(0, Math.floor(x0 / gap) * gap); t < Math.min(x1, S.at(-1)); t += gap) put(`t:${t}`, gap, 'tick', t, t + gap, () => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}${gap < 1 && t % 1 ? '.5' : ''}`);
  for (let i = pl.cutAt(Math.max(0, x0)); i < clips.length && S[i] < x1; i++) {
    const c = clips[i], w = (S[i + 1] - S[i]) * pps;
    put(`cut:${c.id}`, [c.src, c.in, c.out, c.speed, c.freeze, pps, i, h].join(), `cut${isSel('cut', c.id) ? ' sel' : ''}${c.gain === 0 ? ' mute' : ''}`, S[i], S[i + 1], () => film(c, i, w, h), T('Cut {0}', i + 1));
    for (const x of O.texts(c)) { if (x.kind === 'subtitle') continue; put(`text:${c.id}:${x.kind}:${x.k}`, x.text, `text ${x.kind}${x.kind === 'note' || x.kind === 'pop' ? ' up' : ''}${isSel('text', c.id, x.kind, x.k) ? ' sel' : ''}`, S[i] + x.a, S[i] + x.b - 2 / pps, () => esc(x.text), T('Caption: {0}', x.text)); }
    c.sfx?.forEach(([a, name], k) => put(`sound:${c.id}::${k}`, name, `sound${isSel('sound', c.id, null, k) ? ' sel' : ''}`, S[i] + a, S[i] + a + 42 / pps, () => SOUND[name] || name, T('Sound: {0}', SOUND[name] || name)));
  }
  for (const p of st.plan) put(`bgm:${clips[p.i].id}`, p.key, `bgm${isSel('bgm', clips[p.i].id) ? ' sel' : ''}`, p.a, p.b, () => `<span style="position:sticky;left:6px">♪ ${esc(tune(p.key))}</span>`, T('Music: {0}', tune(p.key)));
  for (const [k, e] of nodes) if (!seen.has(k)) { e.remove(); nodes.delete(k); }
  const g = grip(), on = !!g; $('#hl').hidden = $('#hr').hidden = !on;
  if (on) for (const [e, t] of [[$('#hl'), g.a], [$('#hr'), g.b]]) { e.style.left = half + t * pps + 'px'; e.style.top = g.top + 'px'; e.style.height = g.h + 'px'; }
  const want = st.t * pps; if (Math.abs(tl.scrollLeft - want) > .6) { tl.scrollLeft = want; } mine = tl.scrollLeft;
}
function grip() { // what the two handles hold
  if (!sel) return null;
  const i = idx(sel.id), c = clips[i], row = px('--row');
  if (sel.type === 'cut') return { a: st.S[i], b: st.S[i + 1], top: 26 + row * 2, h: H() };
  if (sel.type === 'text' && !O.WHOLE.includes(sel.kind)) { const x = O.texts(c).find(x => x.kind === sel.kind && x.k === sel.k); return x && { a: st.S[i] + x.a, b: st.S[i] + x.b, top: 24, h: row - 3 }; }
  return null;
}
tl.addEventListener('scroll', () => {
  if (st.playing || grab || pinch || Math.abs(tl.scrollLeft - mine) < 1.5) return; // our own scrolling
  mine = tl.scrollLeft; pl.show(tl.scrollLeft / pps); drawTL();
}, { passive: true });
function zoom(k) { pps = clamp(10, pps * k, 320); drawTL(); remember(); }
$('#zin').onclick = () => zoom(1.4); $('#zout').onclick = () => zoom(1 / 1.4);
tl.addEventListener('wheel', e => { pl.pause(); if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(-e.deltaY / 200)); } else if (!e.deltaX) { e.preventDefault(); tl.scrollLeft += e.deltaY; } }, { passive: false });

/* trim */
let grab = null, press = null, pinch = null, sorting = null, quiet = 0;
for (const [id, side] of [['#hl', 'in'], ['#hr', 'out']]) $(id).addEventListener('pointerdown', e => {
  e.preventDefault(); e.stopPropagation(); pl.pause(); done();
  const i = idx(sel.id); e.target.setPointerCapture(e.pointerId);
  grab = { side, i, from: clips, x: e.clientX, t: st.t, c: clips[i], long: O.len(clips[i]), txt: sel.type === 'text' && O.texts(clips[i]).find(x => x.kind === sel.kind && x.k === sel.k) };
});
for (const h of [$('#hl'), $('#hr')]) {
  h.addEventListener('pointermove', e => {
    if (!grab) return;
    const { side, i, from, c, txt, long } = grab, d = (e.clientX - grab.x) / pps, s = c.speed || 1;
    if (txt) { const p = side === 'in' ? { a: clamp(0, txt.a + d, txt.b - .2) } : { b: clamp(txt.a + .2, txt.b + d, long) }; draft('Caption time', O.setText(from, i, sel.kind, sel.k, p)); return; }
    const hold = still(c), max = hold ? c.in + 30 : item(c).seconds;
    const next = hold ? O.trim(from, i, 'out', c.out + (side === 'in' ? -d : d) * s, max) : O.trim(from, i, side, c[side] + d * s, max), n = next[i];
    // pulling the front edge keeps the back edge under the same spot of the screen, so the handle follows the finger
    base ??= clips; baseLabel = 'Length'; use(next); st.t = side === 'in' ? clamp(0, grab.t + O.len(n) - long, st.S.at(-1)) : Math.min(grab.t, st.S.at(-1)); st.i = pl.cutAt(st.t);
    pl.peek(n, hold ? n.in : side === 'in' ? n.in : n.out - .05); drawTL(); $('#now').textContent = T('{0}s', O.len(n).toFixed(1));
  });
  for (const e of ['pointerup', 'pointercancel']) h.addEventListener(e, () => { if (!grab) return; grab = null; quiet = Date.now(); done(); pl.show(st.t); refresh(); });
}
/* long press (or a mouse drag) lifts a cut; two fingers zoom; a mouse drag on empty space scrolls */
tl.addEventListener('pointerdown', e => {
  if (e.button) return;
  pl.pause(); const cut = e.target.closest('.cut');
  press = { x: e.clientX, y: e.clientY, mouse: e.pointerType === 'mouse', id: cut?.dataset.key.slice(4), left: tl.scrollLeft, pid: e.pointerId };
  if (cut && !press.mouse) press.timer = setTimeout(() => lift(press.x), 380);
});
addEventListener('pointermove', e => {
  if (sorting) return drag(e.clientX);
  if (!press) return;
  const far = Math.hypot(e.clientX - press.x, e.clientY - press.y) > 7;
  if (!press.mouse) { if (far) drop(); return; }
  if (far || press.pan) { if (press.id) lift(e.clientX); else { press.pan = true; tl.scrollLeft = press.left - (e.clientX - press.x); } }
});
const drop = () => { clearTimeout(press?.timer); if (press?.pan) quiet = Date.now(); press = null; };
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { drop(); if (sorting) land(n === 'pointerup'); });
tl.addEventListener('touchstart', e => { if (e.touches.length === 2) { drop(); pinch = { d: spread(e), pps }; } }, { passive: true });
tl.addEventListener('touchmove', e => { if (pinch && e.touches.length === 2) { pps = clamp(10, pinch.pps * spread(e) / pinch.d, 320); drawTL(); } if ((sorting || e.touches.length > 1) && e.cancelable) e.preventDefault(); }, { passive: false });
for (const n of ['touchend', 'touchcancel']) tl.addEventListener(n, e => { if (pinch && e.touches.length < 2) { pinch = null; quiet = Date.now(); drawTL(); remember(); } });
const spread = e => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
tl.addEventListener('contextmenu', e => e.preventDefault());
const STEP = 56;
function lift(x) {
  const i = idx(press?.id); clearTimeout(press?.timer); press = null; if (i < 0) return;
  done(); navigator.vibrate?.(12); const r = $('#tlbox').getBoundingClientRect();
  sorting = { i, to: i, left: r.left, w: r.width, x: x - r.left, off: x - r.left - i * STEP - 26 };
  $('#sorter').hidden = false;
  $('#sorter').innerHTML = `<p>${T('Drop cut {0} where it should go', i + 1)}</p>` + clips.map((c, n) => `<i class="${n === i ? 'from' : ''}" style="${pct(item(c), c.in)}"></i>`).join('') + `<i class="drag" style="${pct(item(clips[i]), clips[i].in)}"></i><i class="bar"></i>`;
  const go = () => { if (!sorting) return; const s = sorting; if (s.x < 56) s.off += 9; if (s.x > s.w - 56) s.off -= 9; s.off = clamp(s.w / 2 - clips.length * STEP, s.off, s.w / 2); place(); requestAnimationFrame(go); };
  go();
}
function drag(x) { sorting.x = x - sorting.left; }
function place() {
  const s = sorting, el = $('#sorter').children, n = clips.length; s.to = clamp(0, Math.round((s.x - 26 - s.off) / STEP), n - 1);
  for (let k = 0; k < n; k++) el[k + 1].style.left = s.off + k * STEP + 'px';
  el[n + 1].style.left = s.x - 26 + 'px'; el[n + 2].style.left = s.off + (s.to + (s.to > s.i ? 1 : 0)) * STEP - 4 + 'px';
}
function land(ok) {
  const { i, to } = sorting, id = clips[i].id; sorting = null; quiet = Date.now(); $('#sorter').hidden = true; $('#sorter').innerHTML = '';
  if (ok && i !== to) commit('Order', l => O.move(l, i, to), () => { sel = { type: 'cut', id }; pl.show(st.S[to]); });
}
tl.addEventListener('click', e => {
  if (Date.now() - quiet < 350) return;
  const key = e.target.closest('[data-key]')?.dataset.key.split(':');
  if (!key || key[0] === 't') { pick(null); if (matchMedia('(pointer: fine)').matches) seek((e.clientX - tl.getBoundingClientRect().left - tl.clientWidth / 2) / pps + st.t); return; }
  const [type, id, kind, k] = key; pick(isSel(type, id, kind, +k) && type === 'cut' ? null : { type, id, kind, k: +k });
});

function seek(t) { pl.pause(); pl.show(t); drawTL(); }
function pick(s, stay) { // select; the playhead goes there, so what is edited is what is seen
  done(); hush(); sel = s; panel = s?.type === 'text' ? 'words' : s?.type === 'sound' ? 'sounds' : s?.type === 'bgm' ? wide.matches ? 'tracks' : 'tune' : null;
  if (s && !stay) {
    const i = idx(s.id), x = s.type === 'text' && O.texts(clips[i]).find(x => x.kind === s.kind && x.k === s.k), a = st.S[i] + (x ? x.a : 0), b = x ? st.S[i] + x.b : st.S[i + 1];
    if (s.type !== 'bgm' && (st.t < a || st.t >= b)) seek(a + .001);
  }
  refresh(); if (wide.matches) showSource();
}

/* ---------- tools and panels ---------- */
const HUES = ['white', '0x9BDCFF', '0xFFC2DE', '0xFFE14D', '0xB8F2A6'], KIND = { narr: T('Narration'), subs: T('Speech'), note: T('Thought'), pop: T('Emphasis'), title: T('Title') };
const target = () => sel ? idx(sel.id) : st.i;
const range = (key, name, a, b, by, v, f) => `<label class="ctl"><span>${name}</span><input type="range" data-set="${key}" min="${a}" max="${b}" step="${by}" value="${v}"><output>${f(v)}</output></label>`;
const X = v => `${+v.toFixed(2)}x`, PC = v => `${Math.round(v * 100)}%`, SEC = v => T('{0}s', (+v).toFixed(1));
const SET = { // slider -> (clips before the drag, cut, value)
  speed: [(l, i, v) => O.speed(l, i, v), T('Speed'), X], long: [(l, i, v) => O.trim(l, i, 'out', l[i].in + v * (l[i].speed || 1), 36000), T('Length'), SEC], gain: [(l, i, v) => O.set(l, i, { gain: v }), T('Volume'), PC], music: [(l, i, v) => O.set(l, i, { music: v }), T('Music volume'), PC],
  zoom: [(l, i, v) => O.set(l, i, { zoom: v }), T('Zoom'), X], focus: [(l, i, v) => O.set(l, i, { focus: v }), T('Zoom position'), PC], zoom_y: [(l, i, v) => O.set(l, i, { zoom_y: v }), T('Zoom position'), PC], gamma: [(l, i, v) => O.set(l, i, { gamma: v === 1 ? undefined : v }), T('Brightness'), X],
  tune: [(l, i, v) => { const p = O.music(l).find(p => p.i === i); return O.scaleMusic(l, p.i, p.end, v, st.base); }, T('Music volume'), PC],
  start: [(l, i, v) => O.set(l, i, { bgm_in: v }), T('Song start'), clock],
};
const SONGS = { '': T('All'), mine: T('My music'), upbeat: T('Upbeat'), cafe: T('Cafe, jazz'), calm: T('Calm'), fun: T('Playful'), song: T('With vocals'), korean: T('Korean style'), folk: T('Folk'), grand: T('Grand') }; // the groups of gromedit/bgm.py
const songs = { q: '', kind: '', said: '', busy: false }, group = m => m.mine ? 'mine' : m.kind;
function drawTracks() { // only the list, so the search keeps its keyboard
  const box = $('#side .tracks'); if (!box) return;
  const i = target(), now = st.plan.find(p => i >= p.i && i < p.end)?.key, q = songs.q.trim().toLowerCase();
  box.innerHTML = LIB.music.filter(m => (!songs.kind || group(m) === songs.kind) && (!q || `${m.name} ${SONGS[group(m)] || ''}`.toLowerCase().includes(q))).map(m => `<div><button type="button" class="ib" data-hear="${m.key}" aria-label="${esc(T('Listen to {0}', m.name))}">${icon(hearing?.key === m.key ? 'pause' : 'play')}</button><span>${esc(m.name)}</span><button type="button" class="use" data-tune="${m.key}" aria-pressed="${now === m.key}">${sel?.type === 'bgm' ? T('Use this') : T('From here')}</button></div>`).join('') || `<p class="none">${T('No matching music.')}</p>`;
  $$('[data-songs]').forEach(b => { if (b.dataset.songs !== 'up') b.setAttribute('aria-pressed', b.dataset.songs === songs.kind); });
}
const long = {};
function lasts(key) { // seconds of a song, once its file has told them
  if (long[key] === undefined) { long[key] = 0; const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => { long[key] = a.duration; if (sel?.type === 'bgm') drawSide(); }; a.onerror = () => { delete long[key]; }; a.src = url(`data/media/music/${key}.m4a`); }
  return long[key];
}
const PANEL = {
  speed: c => (still(c) ? range('long', T('Length'), .3, 10, .1, O.len(c), SEC) : range('speed', T('Speed'), .25, 4, .05, c.speed || 1, X)),
  volume: c => (still(c) ? '' : range('gain', T('Clip sound'), 0, 2, .05, c.gain ?? 1, PC)) + range('music', T('Music'), 0, 1.2, .01, c.music ?? st.base, PC),
  zoom: c => range('zoom', T('Zoom'), 1, 3, .01, c.zoom || 1, X) + (c.zoom > 1 ? range('focus', T('Left-right'), 0, 1, .01, c.focus ?? .5, PC) + range('zoom_y', T('Up-down'), 0, 1, .01, c.zoom_y ?? .4, PC) : ''),
  light: c => range('gamma', T('Brightness'), .5, 2.5, .05, c.gamma || 1, X),
  label: c => ['tag', 'hud'].map(k => `<label class="ctl" style="grid-template-columns:5.2em 1fr"><span>${k === 'tag' ? T('Upper left') : T('Upper right')}</span><textarea class="t" rows="1" data-run="${k}">${esc(c[k] || '')}</textarea></label>`).join('') + `<p class="hint">${T('Cuts in a row with the same text change together.')}</p>`,
  flags: c => still(c) && !c.freeze ? '' : `<label class="check"><input type="checkbox" data-flag="freeze" ${c.freeze ? 'checked' : ''}>${T('Freeze the first frame')}</label><label class="check"><input type="checkbox" data-flag="stabilize" ${c.stabilize ? 'checked' : ''}>${T('Reduce shaking (when exporting)')}</label><label class="check"><input type="checkbox" data-flag="rotate" ${c.rotate ? 'checked' : ''}>${T('Turn upside down')}</label>`,
  words: (c, i) => {
    if (sel?.type !== 'text') return '';
    const x = O.texts(c).find(x => x.kind === sel.kind && x.k === sel.k); if (!x) return '';
    return `<textarea class="t" id="words" rows="1" maxlength="200" aria-label="${T('Caption text')}" placeholder="${T('Write a caption')}">${esc(x.text)}</textarea><p class="warn" id="warn" hidden>${T('The text is wider than the picture. Break the line or shorten it.')}</p>`
      + (x.kind === 'title' ? `<label class="ctl" style="grid-template-columns:5.2em 1fr"><span>${T('Subtitle')}</span><textarea class="t" rows="1" data-text="${c.id}|subtitle|0">${esc(c.subtitle || '')}</textarea></label><label class="ctl" style="grid-template-columns:5.2em 1fr"><span>${T('Background')}</span><input type="color" id="tint" value="#${(c.title_color || '0xFFE14D').slice(2).toLowerCase()}"></label>` : '')
      + `<div class="pick" role="group" aria-label="${T('Shape')}">${Object.entries(KIND).map(([k, n]) => `<button type="button" data-kind="${k}" aria-pressed="${k === x.kind}">${n}</button>`).join('')}</div>`
      + (x.kind === 'subs' ? `<div class="pick" role="group" aria-label="${T('Color')}">${HUES.map((h, n) => `<button type="button" class="hue" style="--c:${h === 'white' ? '#fff' : '#' + h.slice(2)}" data-hue="${h}" aria-label="${[T('White'), T('Sky blue'), T('Pink'), T('Yellow'), T('Light green')][n]}" aria-pressed="${(x.color || 'white').toLowerCase() === h.toLowerCase()}"></button>`).join('')}</div>` : '');
  },
  sounds: c => `<div class="pick">${LIB.sfx.map(n => `<button type="button" data-sound="${n}" aria-pressed="${sel?.type === 'sound' && c.sfx?.[sel.k]?.[1] === n}">${SOUND[n] || n}</button>`).join('')}</div>`,
  tune: (c, i) => {
    const p = sel?.type === 'bgm' && st.plan.find(p => p.i === i); if (!p) return '';
    const end = lasts(p.key), from = end ? p.off % end : p.off;
    return range('tune', T('Volume'), 0, 2, .05, 1, PC) + (end ? range('start', T('Song start'), 0, Math.floor(end), .1, from, clock) : '')
      + `<div class="pick"><button type="button" data-hear="${p.key}" data-from>${icon(hearing?.key === p.key ? 'pause' : 'play')}${T('Listen from the start point')}</button>${end ? [-1, 1].map(n => `<button type="button" data-nudge="${n}">${n < 0 ? '−' : '+'}${T('{0}s', 1)}</button>`).join('') : ''}</div>`
      + [['bgm_fade_in', T('Fade in'), false], ['bgm_fade_out', p.end === clips.length ? T('Fade out (always at the end of the film)') : T('Fade out'), p.end === clips.length]].map(([k, n, always]) => `<label class="check"><input type="checkbox" data-flag="${k}" ${always ? 'checked disabled' : c[k] ? 'checked' : ''}>${n}</label>`).join('');
  },
  tracks: () => `<div class="songbar"><div><input id="song" type="search" placeholder="${T('Search music')}" aria-label="${T('Search music')}" value="${esc(songs.q)}" autocomplete="off" enterkeyhint="search"><button type="button" class="use" data-songs="up" ${songs.busy ? 'disabled' : ''}>${T('Upload')}</button></div>
    <div class="kinds" role="group" aria-label="${T('Kind of music')}">${Object.entries(SONGS).filter(([k]) => !k || LIB.music.some(m => group(m) === k)).map(([k, n]) => `<button type="button" class="use" data-songs="${k}">${n}</button>`).join('')}</div><p class="hint" id="songsaid" role="status">${esc(songs.said)}</p></div><div class="tracks"></div>`,
};
const NAME = { speed: T('Speed'), volume: T('Volume'), zoom: T('Zoom'), light: T('Brightness'), label: T('Labels'), flags: T('Effects'), words: T('Caption'), sounds: T('Sounds'), tracks: T('Music'), tune: T('Volume, start and fades') };
function tools() {
  const t = sel?.type, c = clips[target()], b = (act, ic, name, cls = '') => `<button type="button" class="${cls}" data-act="${act}" ${PANEL[act] ? `aria-pressed="${panel === act}"` : ''}>${icon(ic)}${name}</button>`;
  if (!c) return '';
  const back = `<button type="button" class="back" data-act="none" aria-label="${T('Clear the selection')}">${icon('back')}</button>`;
  if (t === 'cut') return back + b('split', 'split', T('Split here')) + b('speed', still(c) ? 'clock' : 'speed', still(c) ? T('Length') : T('Speed')) + b('volume', 'volume', T('Volume')) + b('addtext', 'text', T('Caption')) + b('replace', 'swap', T('Replace')) + b('copy', 'copy', T('Duplicate')) + b('zoom', 'zoom', T('Zoom')) + b('light', 'sun', T('Brightness')) + b('label', 'label', T('Labels')) + b('flags', 'ice', T('Effects')) + b('drop', 'trash', T('Delete'), 'del');
  if (t) return back + (t === 'text' ? b('words', 'text', T('Change')) : t === 'sound' ? b('sounds', 'bell', T('Change sound')) : b('tracks', 'music', T('Change music'))) + b('drop', 'trash', T('Delete'), 'del');
  return b('add', 'add', T('Add')) + b('split', 'split', T('Split here')) + b('addtext', 'text', T('Caption')) + b('tracks', 'music', T('Music')) + b('sounds', 'bell', T('Sounds')) + (wide.matches ? '' : b(view === 'board' ? 'edit' : 'board', view === 'board' ? 'label' : 'board', view === 'board' ? T('Timeline') : T('Storyboard')) + b(view === 'script' ? 'edit' : 'script', view === 'script' ? 'label' : 'script', view === 'script' ? T('Timeline') : T('Script'))) + b('ask', 'chat', T('Ask AI'));
}
function side() {
  const i = target(), c = clips[i], sec = k => { const h = PANEL[k](c, i); return h && `<section><h3>${NAME[k]}</h3>${h}</section>`; };
  if (!c) return '';
  if (!wide.matches) return panel && PANEL[panel] ? `<header><h2>${NAME[panel]}</h2><button type="button" class="ib" data-act="shut" aria-label="${T('Close')}">${icon('x')}</button></header>${PANEL[panel](c, i)}` : '';
  const it = item(c), head = `<section><h3>${T('Cut {0}', i + 1)} · ${T('{0}s', O.len(c).toFixed(1))}</h3><p class="hint">${esc(it.card ? T('Day card') : it.note || it.name)}${still(c) ? '' : ` · ${T('original {0} to {1}', clock(c.in), clock(c.out))}`}</p></section>`;
  if (sel?.type === 'bgm') return head + sec('tune') + sec('tracks');
  if (sel && sel.type !== 'cut') return head + sec(panel || 'words');
  if (panel === 'tracks' || panel === 'sounds') return head + sec(panel);
  return head + `<section>${['speed', 'volume', 'zoom', 'light'].map(k => PANEL[k](c, i)).join('')}</section>` + sec('label') + sec('flags');
}
const drawSide = () => { const x = $('.kinds')?.scrollLeft; $('#side').innerHTML = side(); drawTracks(); if (x) $('.kinds')?.scrollTo(x, 0); $('#tools').innerHTML = tools(); drawAI(); };
function buttons() { $('#undo').disabled = !undo.length && !base; $('#redo').disabled = !redo.length; exportButton(); }
function exportButton() { const b = $('#export'), run = job?.state === 'run' && job.id === P?.id; b.textContent = run ? `${job.total ? Math.round(job.done / job.total * 100) : 0}%` : T('Export'); }
let sideFor = '';
function refresh() {
  if (!st.playing) pl.show(st.t);
  drawTL(); drawSide(); sideFor = clips[target()]?.id; buttons();
  if (view === 'board') drawBoard(); if (view === 'script') drawScript(); $('#total').textContent = '/ ' + clock(st.S.at(-1));
}

const words = () => { const e = $('#words'); if (e) { e.focus(); e.setSelectionRange(e.value.length, e.value.length); } };
function addText(kind) {
  const i = target(), c = clips[i], d = O.len(c); let a = st.t >= st.S[i] && st.t < st.S[i + 1] ? st.t - st.S[i] : 0;
  if (d - a < .6) a = 0;
  kind ??= !c.note && O.texts(c).some(x => ['subs', 'narr'].includes(x.kind) && x.a < a + 1 && x.b > a) ? 'note' : 'narr'; // above a line that is already there
  let k = 0;
  // the empty caption is only a draft: leaving it empty leaves no trace
  pl.pause(); done(); const [next, n] = O.addText(clips, i, kind, '', a, Math.min(d, a + 2.5)); k = n; draft('Add caption', next); sel = { type: 'text', id: clips[i].id, kind, k }; panel = 'words'; drawTL(); drawSide(); buttons(); words();
}
function split() {
  const i = st.i, id = clips[i].id, t = st.t - st.S[i];
  if (!commit('Split here', l => O.split(l, i, t, still(l[i])), () => { if (sel) sel = { type: 'cut', id: clips[i + 1].id }; })) say(T('The playhead is too close to the edge of the cut'));
}
function removeSel() {
  if (!sel) return;
  const s = sel, i = idx(s.id);
  if (s.type === 'cut') { if (clips.length < 2) return say(T('The last cut cannot be deleted')); return commit('Delete', l => O.remove(l, i), () => { sel = null; panel = null; pl.show(Math.min(st.S[Math.min(i, clips.length - 1)], st.t)); }); }
  commit(s.type === 'text' ? T('Delete caption') : s.type === 'sound' ? T('Delete sound') : T('Delete music'), l => s.type === 'text' ? O.removeText(l, i, s.kind, s.k) : s.type === 'sound' ? O.setSound(l, i, s.k, 0, null) : l.map((c, n) => n === i ? O.unmark(c) : c), () => { sel = null; panel = null; });
}
function act(a) {
  if (a === 'none') return pick(null);
  if (a === 'shut') { done(); panel = null; hush(); if (!songs.busy) songs.said = ''; return refresh(); }
  if (a === 'split') return split();
  if (a === 'drop') return removeSel();
  if (a === 'copy') { const i = target(); return commit('Duplicate', l => O.duplicate(l, i), () => { sel = { type: 'cut', id: clips[i + 1].id }; pl.show(st.S[i + 1]); }); }
  if (a === 'addtext') return addText();
  if (a === 'add' || a === 'replace') { pl.pause(); done(); swapping = a === 'replace' ? sel.id : null; document.body.classList.add('picking'); drawItems(); showSource(); return; }
  if (a === 'ask') return ask();
  if (['edit', 'board', 'script'].includes(a)) return setView(a);
  done(); if (a !== 'tracks') hush(); if (a === 'sounds') pl.unlock();
  panel = panel === a ? null : a; if (a === 'words') { panel = a; drawSide(); return words(); }
  refresh();
}
$('#tools').addEventListener('click', e => { const b = e.target.closest('button'); if (b) act(b.dataset.act); });

/* everything typed or slid: input = draft, change = one undo step */
let hearing = null;
const hush = () => { hearing?.pause(); hearing = null; };
document.addEventListener('input', e => {
  const el = e.target, d = el.dataset, i = target(), from = base || clips;
  if (d.set) { const [f, label, fmt] = SET[d.set], v = +el.value; pl.pause(); draft(label, f(from, i, v)); el.nextElementSibling.textContent = fmt(v); pl.show(st.t); if (d.set === 'start' && hearing) hearing.currentTime = v; }
  else if (el.id === 'words') { draft('Caption', O.setText(clips, idx(sel.id), sel.kind, sel.k, { text: el.value })); $('#warn').hidden = !pl.tooWide(); }
  else if (d.text) { const [id, kind, k] = d.text.split('|'); draft('Caption', O.setText(clips, idx(id), kind, +k, { text: el.value })); }
  else if (el.id === 'tint') draft('Title background', O.set(from, i, { title_color: '0x' + el.value.slice(1) }));
  else if (d.run) draft('Labels', O.setRun(from, i, d.run, el.value));
  else if (el.id === 'find') drawItems();
  else if (el.id === 'song') { songs.q = el.value; songs.kind = ''; drawTracks(); }
  else if (el.id === 'memo') store('ask:' + P.id, JSON.stringify(el.value)); // not an edit: writing a request must not clash with what Claude changes
});
document.addEventListener('change', e => {
  const el = e.target, d = el.dataset;
  if (el.name === 'view') return setView(el.value);
  if (el.name === 'kind') return drawItems();
  if (d.flag) return void commit('Effects', l => O.set(l, target(), d.flag === 'freeze' ? { freeze: el.checked, stabilize: undefined } : { [d.flag]: d.flag === 'rotate' ? (el.checked ? 180 : undefined) : el.checked }));
  if (d.set || d.text || d.run || el.id === 'words' || el.id === 'tint') { done(); buttons(); if (d.set === 'zoom' || d.set === 'tune') drawSide(); if (el.id === 'words' && sel && !valid(sel)) { sel = null; panel = null; } drawTL(); }
});
$('#side').addEventListener('click', e => {
  const b = e.target.closest('button'), d = b?.dataset; if (!b) return;
  const i = target();
  if (d.act) return act(d.act);
  if (d.kind && sel?.kind !== d.kind) {
    const s = sel; done(); const c = clips[i], x = O.texts(c).find(x => x.kind === s.kind && x.k === s.k), text = $('#words').value;
    if (O.WHOLE.includes(d.kind) && c[d.kind]) return say(T('This cut already has this kind of caption: {0}', KIND[d.kind]));
    if (!x) { base = null; return addText(d.kind); }
    let k = 0; commit('Caption shape', l => { const r = O.addText(O.removeText(l, i, s.kind, s.k), i, d.kind, text, x.a, x.b); k = r[1]; return r[0]; }, () => { sel = { ...s, kind: d.kind, k }; });
  }
  if (d.hue) commit('Caption color', l => O.setText(l, i, sel.kind, sel.k, { color: d.hue }));
  if (d.sound) {
    pl.unlock(); pl.sound(d.sound);
    if (sel?.type === 'sound') commit('Sounds', l => O.setSound(l, i, sel.k, l[i].sfx[sel.k][0], d.sound)); else { const n = st.i, a = st.t - st.S[n]; commit('Sounds', l => O.setSound(l, n, undefined, a, d.sound)); }
  }
  if (d.hear) { const on = hearing?.key === d.hear; hush(); pl.pause(); $$('[data-hear] svg').forEach(x => { x.outerHTML = icon('play'); }); if (!on) { hearing = new Audio(url(`data/media/music/${d.hear}.m4a`)); hearing.key = d.hear; if (d.from !== undefined) { const a = hearing; a.onloadedmetadata = () => { a.currentTime = st.plan.find(p => p.i === i).off % a.duration; }; } hearing.play().catch(() => {}); b.querySelector('svg').outerHTML = icon('pause'); } }
  if (d.nudge) { const p = st.plan.find(p => p.i === i), v = clamp(0, Math.round((p.off % long[p.key] + +d.nudge) * 10) / 10, Math.floor(long[p.key])); if (hearing) hearing.currentTime = v; commit('Song start', l => O.set(l, i, { bgm_in: v })); }
  if (d.tune) { hush(); const n = sel?.type === 'bgm' ? i : st.i; commit('Music', l => O.set(l, n, { bgm: d.tune, bgm_in: undefined }), () => { sel = { type: 'bgm', id: clips[n].id }; panel = wide.matches ? 'tracks' : 'tune'; }); }
  if (d.songs === 'up') return $('#songfiles').click();
  if (d.songs !== undefined) { songs.kind = d.songs; songs.q = $('#song').value = ''; drawTracks(); $('#side').scrollTop = 0; }
});
$('#songfiles').addEventListener('change', async e => {
  const files = [...e.target.files], bad = []; e.target.value = ''; if (!files.length) return;
  const tell = (said, busy) => { Object.assign(songs, { said, busy }); if ($('#songsaid')) { $('#songsaid').textContent = said; $('[data-songs=up]').disabled = busy; } };
  for (const [n, f] of files.entries()) {
    tell(`${T('Uploading {0}/{1}', n + 1, files.length)} ${f.name}`, true);
    try { const r = await fetch(`api/music/${encodeURIComponent(f.name.replaceAll('/', ' '))}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: f }); if (!r.ok) throw new Error((await r.json()).error); }
    catch (err) { bad.push(`${f.name} (${err.message})`); }
  }
  if (bad.length < files.length) { LIB.music = (await fetch('data/library.json', { cache: 'no-cache' }).then(r => r.json()).catch(() => LIB)).music; Object.assign(songs, { q: '', kind: 'mine' }); }
  tell([files.length > bad.length && T('{0} song{s} added.', files.length - bad.length), bad.length && T('Not added: {0}', bad.join(', '))].filter(Boolean).join(' '), false);
  if (panel === 'tracks') { drawSide(); $('.kinds').scrollLeft = 0; }
});

/* ---------- sources ---------- */
let swapping = null, src = null;
const cutSource = () => sel?.type === 'cut' ? clips[idx(sel.id)]?.src : undefined;
function showSource() { // mark the file of the selected cut in the source list and bring it into view
  const id = cutSource(), find = () => $(`#items [data-src="${id}"]`);
  $$('#items [aria-current]').forEach(b => b.removeAttribute('aria-current')); if (!id) return;
  if (!find()) { $('#find').value = ''; $(`[name=kind][value=${lib.get(id).card ? 'all' : 'trip'}]`).checked = true; drawItems(); } // a search or filter was hiding it
  const b = find(); if (!b) return;
  b.setAttribute('aria-current', 'true'); b.scrollIntoView({ block: 'center' }); requestAnimationFrame(() => b.scrollIntoView({ block: 'center' })); // again: rows get their real height only when they are near
}
function drawItems() {
  const kind = $('[name=kind]:checked').value, q = $('#find').value.trim().toLowerCase(), used = {}; for (const c of clips) used[c.src] = (used[c.src] || 0) + 1;
  // the trip of a film comes from the cuts it is made of: a joined film has more than one
  const years = new Set(clips.map(c => item(c)?.trip.slice(0, 4)).filter(Boolean));
  const l = LIB.items.filter(x => (kind === 'all' || years.has(x.trip.slice(0, 4))) && !(x.card && kind !== 'all') && (kind !== 'photo' || x.kind === 'photo') && (kind !== 'unused' || !used[x.id])
    && (!q || [x.note, x.name, x.time, ...(x.say || []).map(s => s[2])].join(' ').toLowerCase().includes(q))).sort((a, b) => a.time.localeCompare(b.time));
  $('#items').innerHTML = l.map(x => `<button type="button" data-src="${x.id}"${x.id === cutSource() ? ' aria-current="true"' : ''}><i class="thumb" style="${pct(x, x.seconds / 3)}"></i>${used[x.id] ? `<em>${T('used {0}x', used[x.id])}</em>` : ''}<b>${esc(x.card ? x.name : x.note || (x.kind === 'photo' ? T('Photo') : x.name))}</b><small>${x.time.slice(5).replace('T', ' ')}${x.kind === 'photo' ? '' : ` · ${clock(x.seconds)}`}</small></button>`).join('') || `<p class="none">${T('No matching source. Try other words, or tap "All".')}</p>`;
}
const closeMedia = () => { swapping = null; document.body.classList.remove('picking'); };
$('#mediaclose').onclick = closeMedia;
$('#items').addEventListener('click', e => { const b = e.target.closest('button'); if (b) openSource(lib.get(b.dataset.src)); });
const sv = $('#sv');
function openSource(it) {
  pl.pause(); hush(); done(); const photo = it.kind === 'photo', best = it.voice?.[0];
  src = { it, a: photo ? 0 : clamp(0, (best?.[0] ?? it.seconds / 3) - .2, Math.max(0, it.seconds - 2)) }; src.b = photo ? 2.2 : Math.min(it.seconds, src.a + 3);
  $('#h-source').textContent = it.card ? T('Day card') : it.note || it.name; sv.hidden = photo; $('#si').hidden = !photo; $('#range').hidden = $('#rtext').hidden = photo;
  if (photo) $('#si').src = media(it, 'jpg'); else { sv.src = media(it, 'mp4'); sv.poster = ''; }
  $('#rfilm').innerHTML = photo ? '' : Array.from({ length: 12 }, (_, n) => `<i style="${pct(it, (n + .5) / 12 * it.seconds)}"></i>`).join('');
  $('#says').innerHTML = (it.say || []).map(([a, b, t], n) => `<button type="button" data-say="${n}">${clock(a)} ${esc(t)}</button>`).join('');
  $('#withsub').hidden = !it.say?.length; $('#sadd').textContent = swapping ? T('Replace with this') : T('Insert');
  $('#source').showModal(); drawRange(true);
}
function drawRange(go) {
  if (src.it.kind === 'photo') return;
  const { a, b, it } = src; Object.assign($('#rbox').style, { left: a / it.seconds * 100 + '%', right: 100 - b / it.seconds * 100 + '%' });
  $('#rtext').textContent = T('{1}s from {0}', clock(a), (b - a).toFixed(1)); if (go) sv.currentTime = a;
  $$('#says button').forEach((x, n) => { const [p, q] = it.say[n]; x.setAttribute('aria-pressed', p < b - .05 && q > a + .05); });
}
for (const [id, k] of [['#ra', 'a'], ['#rb', 'b']]) {
  $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.target.setPointerCapture(e.pointerId); sv.pause(); src.drag = { x: e.clientX, v: src[k] }; });
  $(id).addEventListener('pointermove', e => { if (!src?.drag) return; const v = src.drag.v + (e.clientX - src.drag.x) / $('#range').clientWidth * src.it.seconds; src[k] = k === 'a' ? clamp(0, v, src.b - .3) : clamp(src.a + .3, v, src.it.seconds); drawRange(); if (!sv.seeking) sv.currentTime = src[k]; });
  for (const n of ['pointerup', 'pointercancel']) $(id).addEventListener(n, () => { src.drag = null; });
}
sv.addEventListener('timeupdate', () => { if (!src) return; $('#rnow').style.left = sv.currentTime / src.it.seconds * 100 + '%'; if (!sv.paused && sv.currentTime >= src.b) { sv.pause(); sv.currentTime = src.a; } });
$('#says').addEventListener('click', e => { const n = e.target.closest('button')?.dataset.say; if (n === undefined) return; const [a, b] = src.it.say[n]; src.a = Math.max(0, a - .05); src.b = Math.min(src.it.seconds, Math.max(a + .3, b + .1)); drawRange(true); sv.play().catch(() => {}); });
$('#source').addEventListener('close', () => { sv.pause(); sv.removeAttribute('src'); sv.load(); src = null; });
$('#sadd').onclick = () => {
  const { it, a, b } = src, photo = it.kind === 'photo', r = x => Math.round(x * 100) / 100, talk = !photo && it.say?.length && $('#withsub input').checked;
  const subs = talk ? it.say.filter(([p, q]) => p < b - .05 && q > a + .05).map(([p, q, t]) => [Math.max(p, r(a)), Math.min(q, r(b)), t, 'white']) : [], i = swapping ? idx(swapping) : -1; let to;
  if (i >= 0) commit('Replace', l => O.set(O.replace(l, i, it.id, r(a), r(b)), i, { subs, push: photo ? .06 : undefined }), () => { to = i; });
  else {
    const n = clips[st.i], after = st.t - st.S[st.i] > O.len(n) / 2 ? 1 : 0, c = { id: O.newId(), src: it.id, in: r(a), out: r(b), gain: subs.length ? 1 : .8, music: subs.length ? .13 : photo ? .6 : .4, subs, push: photo ? .06 : undefined, tag: n.tag, hud: n.hud };
    commit('Add', l => O.insert(l, st.i + after, c), () => { to = idx(c.id); });
  }
  $('#source').close(); closeMedia(); swapping = null; if (to !== undefined) { sel = { type: 'cut', id: clips[to].id }; seek(st.S[to] + .001); refresh(); }
};

/* ---------- other views ---------- */
const lines = c => O.texts(c).map(x => x.text.replace(/\n/g, ' ')).join(' / ');
function drawBoard() {
  $('#board').innerHTML = clips.map((c, i) => `<button type="button" draggable="true" data-n="${i}" class="${sel?.type === 'cut' && sel.id === c.id ? 'here' : ''}"><i class="thumb" style="${pct(item(c), (c.in + (c.freeze ? c.in : c.out)) / 2)}"><span class="no">${i + 1}</span><span class="long">${T('{0}s', O.len(c).toFixed(1))}</span></i><p>${esc(lines(c)) || `<span class="none">${T('No caption')}</span>`}</p></button>`).join('');
}
let boardDrag = -1;
$('#board').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { const i = +b.dataset.n; seek(st.S[i] + .001); pick({ type: 'cut', id: clips[i].id }); } });
$('#board').addEventListener('dragstart', e => { boardDrag = +e.target.closest('button').dataset.n; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); });
$('#board').addEventListener('dragover', e => { const b = e.target.closest('button'); if (boardDrag < 0 || !b) return; e.preventDefault(); $$('#board .over').forEach(x => x !== b && x.classList.remove('over')); b.classList.add('over'); });
$('#board').addEventListener('drop', e => { const b = e.target.closest('button'); e.preventDefault(); if (boardDrag < 0 || !b) return; const i = boardDrag, n = +b.dataset.n, to = n > i ? n - 1 : n; boardDrag = -1; const y = $('#board').scrollTop; commit('Order', l => O.move(l, i, to)); refresh(); $('#board').scrollTop = y; });
$('#board').addEventListener('dragend', () => { boardDrag = -1; $$('#board .over').forEach(x => x.classList.remove('over')); });
function drawScript() {
  const y = $('#script').scrollTop;
  $('#script').innerHTML = clips.map((c, i) => `<section data-n="${i}"><button type="button" class="go"><i class="thumb" style="${pct(item(c), (c.in + (c.freeze ? c.in : c.out)) / 2)}"></i>${i + 1} · ${clock(st.S[i])}</button><div>${O.texts(c).map(x => `<label>${KIND[x.kind] || (x.kind === 'subtitle' ? T('Subtitle') : T('Caption'))}<textarea class="t" rows="1" maxlength="200" data-text="${c.id}|${x.kind}|${x.k}">${esc(x.text)}</textarea></label>`).join('') || `<button type="button" class="add">${T('+ Add a caption')}</button>`}</div></section>`).join('');
  $('#script').scrollTop = y;
}
$('#script').addEventListener('click', e => { const s = e.target.closest('section'); if (!s) return; const i = +s.dataset.n; if (e.target.closest('.add')) { seek(st.S[i] + .001); sel = { type: 'cut', id: clips[i].id }; return addText(); } if (e.target.closest('.go')) { seek(st.S[i] + .001); pick({ type: 'cut', id: clips[i].id }); } });
$('#script').addEventListener('focusin', e => { const s = e.target.closest('section'); if (s && e.target.matches('textarea')) { pl.pause(); const [id, kind, k] = e.target.dataset.text.split('|'), i = idx(id), x = O.texts(clips[i]).find(x => x.kind === kind && x.k === +k); pl.show(st.S[i] + (x?.a || 0) + .02); } });
function setView(v) {
  done(); view = v; document.body.dataset.view = v; $$('[name=view]').forEach(r => { r.checked = r.value === v; });
  $('#tlbox').hidden = v === 'board' || v === 'script'; $('#board').hidden = v !== 'board'; $('#script').hidden = v !== 'script';
  refresh(); follow(true); remember();
}
let here = -1;
function follow(force) { // mark the cut on screen in the list views
  if (!force && here === st.i) return;
  here = st.i; const box = view === 'board' ? $('#board') : view === 'script' ? $('#script') : null; if (!box) return;
  box.querySelector('.here')?.classList.remove('here'); const e = box.children[here]; e?.classList.add('here');
  if (st.playing || force) e?.scrollIntoView({ block: 'center' });
}

/* ---------- sheets ---------- */
function sheet(kind, title, html) { const s = $('#sheet'); s.dataset.kind = kind; $('#h-sheet').textContent = title; $('#sheetbody').innerHTML = html; if (!s.open) s.showModal(); }
$('#sheet').addEventListener('close', () => { if ($('#sheet').open) return; /* opened again before this event came */ $('#sheet').dataset.kind = ''; $('#sheetbody').innerHTML = ''; if (dirty.size) save(); });
$('#sheet').addEventListener('cancel', e => { if ($('#sheet').dataset.kind === 'conflict') e.preventDefault(); });
for (const d of $$('dialog')) d.addEventListener('click', e => { if ((e.target === d && d.dataset.kind !== 'conflict') || e.target.closest('[data-close]')) d.close(); });
const row = () => all.find(d => d.id === P.id) || {};
function drawExport() {
  const run = job?.state === 'run', me = run && job.id === P.id, fresh = P.exported === P.rev && !dirty.size, d = row(), file = `data/samples/${P.id}.mp4?v=${d.version}`;
  sheet('export', T('Export'), (run ? `<p>${me ? T('Making the film. It goes on when you close this.') : T('Film {0} is being made first.', job.id)}</p><progress max="${job.total || 1}" value="${job.done}"></progress><p class="hint">${T('Cut {0} / {1}', job.done, job.total || '?')}</p>`
    : `${job?.state === 'fail' && job.id === P.id ? `<p class="warn">${esc(T('Could not make it: {0}', job.error || ''))}</p>` : ''}<p>${fresh ? T('The finished film has all of your edits.') : T('Some edits are not in the finished film yet. Only the changed cuts are made again.')}</p>`)
    + `<div class="acts">${me ? `<button type="button" data-do="stop">${T('Stop')}</button>` : ''}${run || fresh ? '' : `<button type="button" data-do="render" class="main">${T('Make the finished film')}</button>`}</div>`
    + (d.version ? `<div class="list"><a href="${file}" target="_blank" rel="noopener">${T('Watch the finished film')}<span class="hint">${clock(d.seconds)}</span></a><a href="${file}" download="${esc(`${P.id} ${P.name}.mp4`)}">${T('Save to this device')}${icon('back').replace('<path', '<path transform="rotate(-90 12 12)"')}</a></div>` : ''));
}
$('#export').onclick = () => { pl.pause(); done(); buttons(); drawExport(); };
$('#more').onclick = async () => {
  pl.pause(); done(); const d = row();
  sheet('more', T('{0}. {1}', P.id, P.name), `<p>${esc((P.point || '').replace(/^주제:\s*/, ''))}</p><div class="list"><button type="button" data-do="changes">${T('Changes')}</button><button type="button" data-do="versions">${T('Go back to an earlier version')}</button><button type="button" data-do="ask">${T('Ask AI')}</button><button type="button" data-do="settings">${T('Settings: language, Claude thread')}</button><a href="./?like=${P.id}">${T('Make a new film like this one')}</a></div><p class="hint">${T('Music: Kevin MacLeod (incompetech.com), CC BY 4.0. Length and volume edited.')}<br>${O.music(clips).map(p => `${clock(p.a).slice(0, -2)} ${esc(tune(p.key))}`).join(', ')}</p><p class="hint">${T('The preview is close to the result, at 540p. Stabilizing and sound levelling are applied when you export.')}</p>`);
};
async function showVersions() {
  const l = await api(`projects/${P.id}/history`);
  sheet('versions', T('Earlier versions'), l.length ? `<p class="hint">${T('Choosing one replaces the current edit. Undo brings it back.')}</p><div class="list">${l.map(v => `<button type="button" data-rev="${v.rev}"><span>${v.saved.slice(5, 16).replace('T', ' ')} · ${v.by === 'web' ? T('Edited here') : 'Claude'}<br><small>${esc((v.what || '').split(', ').map(w => T(w)).join(', '))}</small></span><small>${T('{0} cut{s}', v.cuts)}</small></button>`).join('')}</div>` : `<p>${T('No earlier versions yet. Once you start editing, one is kept every 5 minutes.')}</p>`);
}
async function settle() { // render and Claude both read the saved file
  await save(); for (let n = 0; (saving || dirty.size) && $('#sheet').dataset.kind !== 'conflict' && n < 40; n++) await new Promise(r => setTimeout(r, 200));
  if (dirty.size) throw new Error(T('Saving has not finished. Please check the connection'));
}
const request = key => { const c = cur(); return buildEdit(P, { n: st.i + 1, id: c.id, at: clock(st.t), file: item(c).name, say: lines(c) }, $('#memo').value, key); };
const newKey = () => Date.now().toString(36);
const ASKS = [T('Add our trip photos'), T('Make it shorter'), T('Make the captions funnier'), T('Make the music more upbeat'), T('Make the first scene more fun'), T('Show a photo of each place on the map'), T('Also make a 30-second vertical Short')];
$('#ai').onclick = () => ask();
function ask(again) { // again: go on writing where it was interrupted
  pl.pause(); done();
  sheet('ask', T('Ask AI'), `<p class="hint">${T('Claude continues this edit. It is also told that you are looking at cut {0}.', st.i + 1)}</p><textarea class="t" id="memo" rows="3" maxlength="4000" aria-label="${T('What to ask for')}" placeholder="${T('What should change?')}">${esc(recall('ask:' + P.id) ?? P.memo ?? '')}</textarea><div class="chips">${ASKS.map(a => `<button type="button" data-ask="${a}">${a}</button>`).join('')}</div><div class="acts"><button type="button" data-close>${T('Close')}</button><button type="button" data-do="copyask">${T('Copy')}</button><button type="button" data-do="sendask" class="main">${T('Send to Claude')}</button></div><p id="askmsg" role="status" class="hint"></p>`);
  if (again) { const m = $('#memo'); m.focus(); m.setSelectionRange(m.value.length, m.value.length); }
}
$('#sheet').addEventListener('click', async e => {
  const b = e.target.closest('button'), d = b?.dataset; if (!b) return;
  try {
    if (d.ask) { const m = $('#memo'); m.value = [m.value.trim(), d.ask].filter(Boolean).join('\n'); m.dispatchEvent(new Event('input', { bubbles: true })); }
    if (d.rev) { const v = await api(`projects/${P.id}/history/${d.rev}`); commit('Earlier versions', () => v.clips); $('#sheet').close(); }
    if (d.do === 'versions') await showVersions();
    if (d.do === 'changes') await showChanges();
    if (d.do === 'ask') ask();
    if (d.do === 'theirs') { clearTimeout(timer); dirty.clear(); store('draft:' + P.id, null); $('#sheet').close(); await pull(T('Loaded the other edit')); if (asking) ask(true); }
    if (d.do === 'mine') { P.rev = (await api(`projects/${P.id}/state`)).rev; dirty.add('Overwrite'); $('#sheet').close(); if (asking) { ask(true); save(); } }
    if (d.do === 'stop') { job = await api('job', 'DELETE'); drawExport(); exportButton(); }
    if (d.do === 'render') {
      b.disabled = true; await settle();
      job = await api(`projects/${P.id}/render`, 'POST'); drawExport(); exportButton(); poll();
    }
    if (d.do === 'settings') relay.settings();
    if (d.do === 'sendask') {
      const m = $('#askmsg');
      if (!$('#memo').value.trim()) { m.textContent = T('Please write what you want first.'); return $('#memo').focus(); }
      b.disabled = true; m.innerHTML = '<span class="spin"></span>' + T('Sending.'); // stays off once sent, so a second tap cannot send it twice
      try { const key = newKey(), memo = $('#memo').value.trim(), text = request(key); await settle(); drawAI(await relay.send(text, { id: P.id, key, text: memo })); m.innerHTML = '<span class="spin"></span>' + T('Claude is working on it. You can close this; a red dot appears when it is done.'); }
      catch (err) { b.disabled = false; m.textContent = err.message; }
    }
    if (d.do === 'copyask') {
      const text = request(newKey()); let ok = true;
      try { await navigator.clipboard.writeText(text); } catch { ok = false; }
      if (ok) $('#askmsg').textContent = T('Copied. Paste it into a chat with Claude.'); else { $('#askmsg').textContent = T('Copying is blocked. Please copy the text below yourself.'); $('#askmsg').insertAdjacentHTML('afterend', `<pre>${esc(text)}</pre>`); }
    }
  } catch (err) { say(err.message, true); if (b.isConnected) b.insertAdjacentHTML('afterend', `<p class="warn">${esc(err.message)}</p>`); }
});

/* ---------- transport and keys ---------- */
const toggle = () => { if (!st.ready) return; hush(); if (st.playing) pl.pause(); else { done(); pl.play(); } };
$('#play').onclick = toggle; $('#screen').onclick = toggle;
$('#undo').onclick = () => { if (base) done(); step(undo, redo, 'Undo'); }; $('#redo').onclick = () => step(redo, undo, 'Redo');
// full screen and the place in the film are in the address, so a copied link opens the same picture
let telling = 0;
function address() {
  const q = new URLSearchParams(location.search), on = document.body.classList.contains('full'); telling = 0;
  for (const [k, v] of [['full', 1], ['t', st.t.toFixed(1)]]) on ? q.set(k, v) : q.delete(k);
  history.replaceState(null, '', '?' + q);
}
$('#full').onclick = () => {
  const on = document.body.classList.toggle('full'); address();
  if (on) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen();
};
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.body.classList.remove('full'); address(); drawTL(); });
function playButton() {
  const b = $('#play'), n = Math.floor(st.loaded * 100); b.disabled = !st.ready;
  b.innerHTML = st.ready ? icon(st.playing ? 'pause' : 'play') : `${n}%`; b.setAttribute('aria-label', st.ready ? st.playing ? T('Pause') : T('Play') : T('Getting ready to play, {0}%', n));
}
st.onload = playButton;
st.onstate = () => { document.body.classList.toggle('playing', st.playing); playButton(); if (!st.playing) { drawTL(); remember(); if (!sel) drawSide(); } };
let lastTick = 0;
st.onframe = () => {
  if (!grab) $('#now').textContent = clock(st.t);
  if (document.body.classList.contains('full')) telling ||= setTimeout(address, 500); // Safari allows 100 changes in 30 seconds
  if (st.playing) { if (view !== 'board' && view !== 'script') drawTL(); }
  else if (!sel && wide.matches && !base && clips[st.i]?.id !== sideFor && !document.activeElement?.closest?.('#side')) { clearTimeout(lastTick); lastTick = setTimeout(() => { drawSide(); sideFor = clips[st.i]?.id; }, 120); }
  follow();
};
addEventListener('keydown', e => {
  if (!P || document.querySelector('dialog[open]')) return;
  const typing = e.target.closest('textarea, input:not([type=range], [type=checkbox], [type=radio])'), cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (typing) { if (e.key === 'Escape') e.target.blur(); return; }
  if (e.key === ' ' && e.target.closest('button')) return;
  if (e.target.matches('input') && e.key.startsWith('Arrow')) return;
  const go = d => () => seek(st.t + d), i = st.i, f = cmd ? { z: () => (e.shiftKey ? $('#redo') : $('#undo')).click(), d: () => act('copy'), y: () => $('#redo').click() }[k]
    : { ' ': toggle, arrowleft: go(e.shiftKey ? -1 : -1 / O.FPS), arrowright: go(e.shiftKey ? 1 : 1 / O.FPS), arrowup: () => seek(st.S[st.t - st.S[i] > .1 ? i : Math.max(0, i - 1)]), arrowdown: () => seek(st.S[Math.min(clips.length - 1, i + 1)] + .001), s: split, t: () => addText(), delete: removeSel, backspace: removeSel, escape: () => { if (document.body.classList.contains('full')) $('#full').click(); else { closeMedia(); pick(null); } }, f: () => $('#full').click(),
      '=': () => zoom(1.4), '+': () => zoom(1.4), '-': () => zoom(1 / 1.4), 1: () => setView('edit'), 2: () => setView('board'), 3: () => setView('script'), 4: () => setView('big') }[k];
  if (f) { e.preventDefault(); f(); }
});
new ResizeObserver(() => { if (P) drawTL(); }).observe(tl);
wide.addEventListener('change', () => { if (!wide.matches && view === 'big') setView('edit'); else if (P) refresh(); if (wide.matches && P) drawItems(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && P) { done(); if (dirty.size) { keep(); save(); } remember(); } });
addEventListener('pagehide', () => { if (P) { remember(); if (dirty.size || base) keep(); } });

/* ---------- start ---------- */
(async () => {
  const q = new URLSearchParams(location.search), want = q.get('v') || '';
  [LIB, all, P] = await Promise.all([fetch('data/library.json', { cache: 'no-cache' }).then(r => r.json()), fetch('data/samples/index.json', { cache: 'no-cache' }).then(r => r.json()), api('projects/' + encodeURIComponent(want))]);
  for (const i of LIB.items) lib.set(i.id, i);
  document.title = `${P.id} ${P.name}`; $('#name').innerHTML = `<span class="no">${P.id}</span>${esc(P.name)}`; st.base = P.settings.bgm_gain ?? .35;
  const ui = recall('ui:' + P.id) || {}, u = recall('undo'), d = recall('draft:' + P.id); pps = ui.pps || (wide.matches ? 80 : 60); st.t = ui.t || 0;
  if (q.has('full')) { document.body.classList.add('full'); st.t = Math.max(0, +q.get('t') || 0); } // the browser's own full screen needs a tap, so this fills the window
  use(P.clips); if (u?.id === P.id && u.rev === P.rev) undo = u.undo;
  setView(wide.matches || ui.view !== 'big' ? ui.view || 'edit' : 'edit'); say(T('Saved')); if (wide.matches) drawItems();
  if (d && !same(d.clips, P.clips)) { undo.push(clips); use(d.clips); P.memo = d.memo; dirty.add('Unsent edits'); refresh(); if (d.rev === P.rev) save(); else conflict(); } else store('draft:' + P.id, null);
  poll();
})().catch(e => { $('#name').textContent = T('Could not open it'); $('#work').innerHTML = `<p style="padding:24px">${esc(e.message)}. <a href="./">${T('Back to my films')}</a></p>`; });
