// Sorting the Google Photos of a trip: what stays and what goes, day by day. It keeps the choice (server/keep.mjs). Only after the user confirms, what goes moves to the bin of Google Photos in the background (gromedit/bin.py).
// keep.html?v=<film> or ?t=<first day of the trip>, #<day>/<view>[/<photo that is open>]
import { $, $$, esc } from './dom.js';

const note = $('#say'), GAP = 90, want = new URLSearchParams(location.search), who = want.get('t') || want.get('v') || ''; // photos less than GAP seconds apart are one moment
let trip = null, day = '', view = 'moments', only = 'all', open = null, back = null, peeked = null, slid = false, quiet = 0, timer = 0;
const items = (d = day) => trip.items.filter(x => x.at.startsWith(d)), find = id => trip.items.find(x => x.id === id), time = x => x.at.slice(11, 16), src = (x, small = '') => `data/keep/${encodeURIComponent(x.id)}${small}.jpg`;
const ready = (d = day) => items(d).every(x => x.first !== null), off = x => x.bin || x.moving, stays = l => l.filter(x => x.keep === true && !off(x)), goes = l => l.filter(x => x.keep === false && !x.bin);
const amount = l => [[l.filter(x => !x.video).length, '{0} photo{s}'], [l.filter(x => x.video).length, '{0} video{s}']].filter(([n]) => n).map(([n, s]) => T(s, n)).join(', ') || '0';
const google = x => `https://photos.google.com/photo/${encodeURIComponent(x.id)}`, state = x => x.bin ? T('In the bin') : x.moving ? T('Moving to the bin') : x.keep === null ? T('Not chosen yet') : x.keep ? T('Stays') : T('Goes');
const say = t => { note.textContent = t; clearTimeout(quiet); quiet = setTimeout(() => { note.textContent = ''; }, 3000); };
async function call(method, body) {
  const r = await fetch(`api/keep/${encodeURIComponent(trip?.id || who)}`, method && { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || T('Server error {0}', r.status)), { find: d.find });
  return d;
}
function moments(l) { const out = []; let last = -Infinity; for (const x of l) { const t = Date.parse(x.at) / 1000; if (t - last > GAP) out.push([]); out.at(-1).push(x); last = t; } return out; }
function why(x) {
  if (off(x)) return '';
  if (x.keep === null) return '';
  if (x.keep) return x.first ? x.why : T('You chose it');
  if (x.first) return T('You took it out');
  const n = stays(moments(items()).find(m => m.includes(x))).length;
  return n ? T('{0} of this moment stay{s}', n) : T('Not in the suggestion');
}

/* ---------- the page ---------- */
const waits = x => trip.load && !x.pic && !x.gone;
function loading() { // how far the previews are, and what cannot come from this computer
  const all = trip.items.filter(x => !x.gone), off = items().filter(x => !x.pic && x.gone).length, p = $('#load');
  p.innerHTML = trip.load ? `<span class="spin"></span>${T('Loading previews: {0} of {1}', all.filter(x => x.pic).length, all.length)}` : trip.fail ? T('The previews could not be made. Open this page again to try once more.') : off ? T('{0} preview{s} of this day are not on this computer. Claude gets them when you ask for a suggestion.', off) : '';
  p.hidden = !p.innerHTML;
}
const shot = x => x.pic ? `<img src="${src(x, 's')}" alt="" loading="lazy" draggable="false">` : waits(x) ? `<i class="wait" data-wait="${esc(x.id)}"></i>` : `<i>${T('No preview')}</i>`;
const card = x => `<div class="shot ${off(x) ? 'b' : x.keep ? 'k' : ''}"><button type="button" class="p" data-open="${esc(x.id)}" aria-label="${T('{0}, large view', `${time(x)} ${state(x)}`)}">${shot(x)}</button>${x.video ? `<span class="v">▶ ${T('Video')}</span>` : ''}${off(x) ? `<span class="in">${state(x)}</span>` : `<button type="button" class="t" data-pick="${esc(x.id)}" aria-pressed="${x.keep === true}" aria-label="${T('Keep the one of {0}', time(x))}"></button>`}${x.keep && !off(x) ? `<small>${time(x)} ${esc(why(x))}</small>` : ''}</div>`;
const askBox = () => ready() ? '' : `<div class="ask1"><p><b>${T('There is no suggestion for this day yet.')}</b> ${T('Nothing counts as leaving until there is one.')}</p>${trip.run ? `<p><span class="spin"></span>${T('Claude is choosing. The page updates by itself.')}</p>` : `<button type="button" id="askgo" class="main">${T('Ask Claude for a suggestion')}</button><p class="hint">${T('Claude looks at the photos of this trip in Google Photos and saves small copies on this computer. It changes nothing in Google Photos.')}</p>`}</div>`;
function draw() {
  const l = items(), k = stays(l), top = scrollY, rows = $$('.moment > div').map(r => r.scrollLeft);
  $('#days').innerHTML = [...new Set(trip.items.map(x => x.at.slice(0, 10)))].map(d => { const n = stays(items(d)).length; return `<button type="button" data-day="${d}" aria-pressed="${d === day}"><b>${new Date(d + 'T00:00').toLocaleDateString(LANG, { month: 'short', day: 'numeric', weekday: 'short' })}</b><small>${ready(d) ? T('{0} of {1} stay', n, items(d).length) : T('No suggestion')}</small></button>`; }).join('');
  for (const [box, on] of [['views', view], ['only', only]]) for (const b of $$(`#${box} button`)) b.setAttribute('aria-pressed', (b.dataset.view || b.dataset.only) === on);
  $('#only [data-only=keep]').textContent = `${T('Only what stays')} ${k.length}`;
  $('#undo').hidden = !l.some(x => !off(x) && x.keep !== x.first); $('#clear').hidden = trip.bin?.run || !goes(trip.items).length; $('#tools').hidden = false;
  const left = l.filter(x => x.keep === null).length, partner = trip.partner ? ` · ${T('{0} photo{s} only your partner has are not here', trip.partner)}` : '';
  $('#sum').innerHTML = `${T('Stays')} <b>${amount(k)}</b> · ${T('Goes')} <i>${amount(goes(l))}</i>${left ? ` · ${T('Not chosen yet')} ${left}` : ''}<small> · ${T('Nothing is deleted until you confirm')}${partner}</small>`;
  loading(); moved(); document.body.style.setProperty('--h', $('#head').offsetHeight + 'px');
  const shown = only === 'keep' ? k : l, none = `<p class="hint">${T('Nothing stays on this day yet.')}</p>`;
  if (!shown.length) $('#main').innerHTML = askBox() + none;
  else if (view === 'wall') {
    $('#main').innerHTML = `${askBox()}<div id="wallbox"><div id="wall">${shown.map(x => `<button type="button" data-open="${esc(x.id)}" class="${off(x) ? 'b' : x.keep && only === 'all' ? 'k' : x.keep === false ? 'out' : ''}" aria-label="${T('{0}, large view', `${time(x)} ${state(x)}`)}">${shot(x)}${x.video ? '<span>▶</span>' : ''}</button>`).join('')}</div><aside id="peek"></aside></div>`;
    fit(); peek(shown.find(x => x.id === peeked) || k[0] || shown[0]);
  } else if (only === 'keep') $('#main').innerHTML = `${askBox()}<div class="kept">${k.map(card).join('')}</div>`;
  else {
    $('#main').innerHTML = `${askBox()}<div id="moments">${moments(l).map(m => { const n = stays(m).length, out = goes(m).length === m.length; return `<section class="moment"><h2>${time(m[0])} <small class="${out ? 'none' : ''}">${m.length === 1 ? state(m[0]) : m.some(x => x.keep === null) ? T('{0} together', m.length) : out ? T('all {0} go', m.length) : T('{0} of {1} stay', n, m.length)}</small></h2><div>${m.map(card).join('')}</div></section>`; }).join('')}</div>`;
    $$('.moment > div').forEach((r, i) => { r.scrollLeft = rows[i] || 0; });
  }
  scrollTo(0, top);
}
const address = () => `#${day}/${view}${open ? `/${open}` : ''}`;
function show() { draw(); if (open) large(); else if ($('#big').open) { $('#big').close(); document.body.append(note); $('#big').innerHTML = ''; if (back) $(`#main [data-open="${CSS.escape(back)}"]`)?.scrollIntoView({ block: 'nearest' }); back = null; } }
function fromAddress() {
  const [d, v, id] = location.hash.slice(1).split('/'), days = [...new Set(trip.items.map(x => x.at.slice(0, 10)))];
  day = days.includes(d) ? d : days.find(d => ready(d)) || days[0]; view = v === 'wall' ? v : 'moments'; open = id && items().some(x => x.id === id) ? id : null; show();
}
const go = () => { history.pushState(null, '', address()); show(); scrollTo(0, 0); };

/* ---------- choosing. The page changes at once and goes back if it could not be saved ---------- */
let saving = Promise.resolve();
function pick(id, keep = !find(id).keep) {
  const x = find(id), was = x.keep; if (off(x)) return say(state(x)); x.keep = keep; show(); say(keep ? T('It stays') : T('It goes'));
  saving = saving.then(() => call('PUT', { id, keep })).catch(e => { x.keep = was; show(); say(T('Could not save it: {0}', e.message)); });
}
async function undo() {
  const d = day; try { await saving; await call('PUT', { day: d }); for (const x of items(d)) if (!off(x)) x.keep = x.first; show(); say(T('Back to the suggestion')); } catch (e) { say(T('Could not save it: {0}', e.message)); }
}
async function ask(b) {
  b.disabled = true; const key = `k${trip.id.replaceAll('-', '')}${Date.now().toString(36)}`;
  try { await relay.send(keepPrompt(trip.id, key), { id: 'free', key, text: T('Choose the photos to keep: {0}', trip.title) }); trip.run = true; show(); watch(); } catch (e) { b.disabled = false; say(e.message); }
}
function watch() { // until the previews are there and Claude is done
  clearTimeout(timer); if (!trip.run && !trip.load && !trip.bin?.run) return;
  timer = setTimeout(async () => { if (!document.hidden) try { await saving; const now = saving, d = await call(); if (now === saving) fresh(d); } catch { /* the next round tries again */ } watch(); }, trip.load ? 1500 : trip.bin?.run ? 3000 : 8000);
}
function fresh(d) { // what just arrived. While previews load only their places change, so the page does not jump and a tap is not lost
  const was = trip, x = open && JSON.stringify(find(open)), same = t => JSON.stringify({ ...t, items: t.items.map(({ keep, first, why, bin, moving }) => [keep, first, why, bin, moving]) }); if (JSON.stringify(d) === JSON.stringify(was)) return;
  trip = d;
  if (same(was) === same(d)) { for (const i of $$('i[data-wait]')) { const y = find(i.dataset.wait); if (y.pic) i.outerHTML = shot(y); } loading(); } else draw();
  if (open && JSON.stringify(find(open)) !== x) large();
}

/* ---------- to the bin of Google Photos, after a confirmation ---------- */
const WHY = {
  youtube: T('YouTube does not play every film of the trip in 1080p yet, or another version of it. Nothing was moved. Try again when YouTube is done.'),
  login: T('Google Photos asked to sign in. Sign in in the browser on your Mac, then continue.'), search: T('Google Photos showed no photos for that day. Try again in a few hours.'),
  count: T('Google Photos selected something else than asked, so nothing was moved in that step.'), dialog: T('Google Photos looks different than expected, so nothing was moved in that step.'),
  bin: T('The photos could not be found in the bin, so it stopped there. Look into the bin of Google Photos.'), aside: T('The browser on your Mac did not answer.'), stop: T('You stopped it.') };
WHY.other = WHY.count;
function moved() { // how far it is, or how it ended
  const b = trip.bin, box = $('#bin'); box.hidden = !b; if (!b) return; const more = b.total - b.done - b.left;
  const html = b.run ? `<span><span class="spin"></span>${T('Moving to the bin: {0} of {1}', b.done, b.total)}</span><button type="button" id="halt">${T('Stop')}</button>`
    : `<span>${T('{0} of {1} are in the bin of Google Photos.', b.done, b.total)} ${b.error ? esc(WHY[b.error] || WHY.aside) : ''} ${b.left ? T('{0} could not be found in Google Photos.', b.left) : ''} ${more ? T('Confirm again to move the rest.') : ''}</span><a href="https://photos.google.com/trash" target="_blank" rel="noreferrer">${T('Open the bin')}</a>`;
  if (box.innerHTML !== html) box.innerHTML = html;
}
function sure() { // which days. Those where nothing was changed say so: they may not have been looked at
  const days = [...new Set(goes(trip.items).map(x => x.at.slice(0, 10)))], not = trip.films.filter(f => !f.youtube);
  $('#which').innerHTML = `${days.length > 1 ? `<label><input type="checkbox" id="every">${T('All days')}<small>${amount(goes(trip.items))}</small></label>` : ''}${days.map(d => `<label><input type="checkbox" value="${d}" checked>${new Date(d + 'T00:00').toLocaleDateString(LANG, { month: 'long', day: 'numeric', weekday: 'short' })}<small>${items(d).every(x => x.keep === x.first) ? `${T('as suggested')} · ` : ''}${amount(goes(items(d)))}</small></label>`).join('')}`;
  $('#unmade').textContent = not.length || !trip.films.length ? T('Every film of the trip has to be on YouTube first') + (not.length ? `: ${not.map(f => `${f.id} ${f.name}`).join(', ')}` : '') : ''; ticked(); $('#sure').showModal();
}
const ticks = () => { const days = $$('#which input:not(#every)').filter(i => i.checked).map(i => i.value); return goes(trip.items.filter(x => days.includes(x.at.slice(0, 10)))); };
function ticked() { const n = ticks().length, all = $('#every'); $('#go').textContent = T('Move {0} to the bin', n); $('#go').disabled = !n || !trip.films.length || trip.films.some(f => !f.youtube); if (all) all.checked = $$('#which input:not(#every)').every(i => i.checked); }
$('#which').addEventListener('change', e => { if (e.target.id === 'every') for (const i of $$('#which input')) i.checked = e.target.checked; ticked(); });
async function clear() {
  const ids = ticks().map(x => x.id); $('#go').disabled = true;
  try { await saving; await call('POST', { ids }); trip = await call(); $('#sure').close(); show(); watch(); } catch (e) { $('#sure').close(); say(e.message); }
}
async function halt(b) { b.disabled = true; try { await call('DELETE', {}); say(T('It stops after this step.')); } catch (e) { say(e.message); } }

/* ---------- one photo over the whole screen ---------- */
const around = () => { const l = items(), x = find(open); return only === 'keep' ? l.filter(y => y.keep || y === x) : l; };
function large() {
  const box = $('#big'), l = around(), x = find(open), i = l.indexOf(x), was = $('#strip')?.scrollLeft, held = box.contains(document.activeElement) && document.activeElement.closest('[data-pick]');
  if (!box.open) box.showModal();
  box.innerHTML = `<div id="stage" tabindex="-1" class="${x.clip ? 'film' : ''}">${x.clip ? `<video src="data/keep/${encodeURIComponent(x.id)}.mp4" poster="${src(x)}" controls playsinline preload="metadata"></video>` : x.pic ? `<img src="${src(x)}" alt="${time(x)}" draggable="false">` : `<p>${waits(x) ? '<span class="spin"></span>' : T('No preview')}</p>`}</div>
    <button type="button" id="shut" aria-label="${T('Close')}">✕</button>${i ? `<button type="button" class="nav prev" data-go="-1" aria-label="${T('Previous')}">‹</button>` : ''}${i < l.length - 1 ? `<button type="button" class="nav next" data-go="1" aria-label="${T('Next')}">›</button>` : ''}
    <div class="low"><div class="cap"><p><b>${i + 1}/${l.length} · ${time(x)}</b> ${esc(why(x))}<br><a href="${google(x)}" target="_blank" rel="noreferrer">${T('Open in Google Photos')}</a></p><button type="button" data-pick="${esc(x.id)}" class="${x.keep ? 'k' : ''}" aria-pressed="${x.keep === true}">${x.keep && !off(x) ? '✓ ' : ''}${state(x)}</button></div>
    <div id="strip">${l.map(y => `<button type="button" data-open="${esc(y.id)}" class="${y.keep ? 'k' : ''}" aria-current="${y === x}" aria-label="${time(y)}">${y.pic ? shot(y) : ''}</button>`).join('')}</div></div>`;
  box.append(note); // it has to be in the dialog to be seen, and drawing the dialog again takes it out
  (held ? box.querySelector('.cap [data-pick]') : $('#stage')).focus();
  const s = $('#strip'), c = s.querySelector('[aria-current=true]'); s.scrollLeft = was ?? 0; s.scrollTo({ left: c.offsetLeft - s.clientWidth / 2 + 22, behavior: was === undefined ? 'auto' : 'smooth' });
  for (const y of [l[i + 1], l[i - 1]]) if (y?.pic) new Image().src = src(y);
}
function turn(id) { open = id; history.replaceState(history.state, '', address()); large(); }
function step(n) { const l = around(), x = l[l.indexOf(find(open)) + n]; if (x) turn(x.id); }
function shut() { back = open; if (history.state?.big) return history.back(); open = null; history.replaceState(null, '', address()); show(); }
$('#big').addEventListener('cancel', e => { e.preventDefault(); shut(); });

/* ---------- the wall: the whole day on one screen, sliding over it shows each photo large ---------- */
function fit() {
  const w = $('#wall'); if (!w) return;
  const room = Math.max(260, innerHeight - w.getBoundingClientRect().top - scrollY - 16), wide = w.clientWidth;
  for (let n = 4; n < 80; n++) { w.style.gridTemplateColumns = `repeat(${n}, minmax(0, 1fr))`; w.style.gridAutoRows = `${(wide - (n - 1) * 3) / n * 4 / 3}px`; if (w.scrollHeight <= room) break; }
}
function peek(x) {
  peeked = x.id; $('#wall .on')?.classList.remove('on'); $(`#wall [data-open="${CSS.escape(x.id)}"]`)?.classList.add('on');
  $('#peek').innerHTML = `${x.pic ? `<img src="${src(x)}" alt="">` : ''}<p>${time(x)} <b class="${x.keep ? 'k' : ''}">${state(x)}</b> ${esc(why(x))}</p>`;
}
function under(e) {
  const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('#wall [data-open]'); if (!b) return;
  const p = $('#peek'); if (b.dataset.open !== peeked || !p.classList.contains('up')) peek(find(b.dataset.open));
  if (e.pointerType !== 'mouse') { const low = e.clientY > innerHeight / 2; p.classList.add('up'); p.style.top = low ? '12px' : 'auto'; p.style.bottom = low ? 'auto' : '12px'; }
}
let from = null, press = 0;
document.addEventListener('pointerdown', e => {
  slid = false; from = null; if (e.pointerType === 'mouse') return;
  if (e.target.closest('#wall')) { from = { x: e.clientX, y: e.clientY }; press = setTimeout(() => { slid = true; under(e); }, 180); }
  else if (e.target.closest('#stage') && e.target.tagName !== 'VIDEO') from = { x: e.clientX, stage: true };
});
document.addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') { if (e.target.closest?.('#wall')) under(e); return; }
  if (from && !from.stage && (slid || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10)) { clearTimeout(press); slid = true; under(e); }
});
const letGo = e => { clearTimeout(press); $('#peek')?.classList.remove('up'); if (from?.stage && e.type === 'pointerup') { const d = e.clientX - from.x; if (Math.abs(d) > 50) step(d < 0 ? 1 : -1); } from = null; };
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, letGo);
document.addEventListener('contextmenu', e => { if (e.target.closest('#wall')) e.preventDefault(); });

document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !trip) return; const d = b.dataset;
  if (d.day) { day = d.day; go(); } else if (d.view) { view = d.view; go(); } else if (d.only) { only = d.only; show(); scrollTo(0, 0); }
  else if (d.pick) pick(d.pick); else if (d.go) step(+d.go);
  else if (d.open) { if (slid) { slid = false; return; } if (open) return turn(d.open); open = d.open; history.pushState({ big: true }, '', address()); large(); }
  else if (b.id === 'shut') shut(); else if (b.id === 'undo') undo(); else if (b.id === 'askgo') ask(b); else if (b.id === 'anyway') $('#warn').close();
  else if (b.id === 'clear') sure(); else if (b.id === 'notyet') $('#sure').close(); else if (b.id === 'go') clear(); else if (b.id === 'halt') halt(b);
});
document.addEventListener('keydown', e => {
  if (!open || e.metaKey || e.ctrlKey || e.target.tagName === 'VIDEO') return;
  if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1);
  if (e.key === ' ' && !e.target.closest('button, a')) { e.preventDefault(); pick(open); }
});
addEventListener('popstate', () => { if (trip) fromAddress(); });
addEventListener('resize', () => { document.body.style.setProperty('--h', $('#head').offsetHeight + 'px'); fit(); });

try {
  trip = await call(); $('#title').textContent = document.title = trip.title; fromAddress(); watch();
  const not = trip.films.filter(f => f.made !== 'yes');
  if (not.length) { $('#films').innerHTML = not.map(f => `<li><a href="editor.html?v=${esc(f.id)}"><span class="no">${esc(f.id)}</span>${esc(f.name)}</a><small>${f.made === 'none' ? T('No finished film') : T('Has changes that are not in the finished film')}</small></li>`).join(''); $('#warn').showModal(); }
} catch (e) { $('#main').innerHTML = `<p>${esc(e.message)}</p>${e.find ? `<p><a href="./?find">${T('Find trips')}</a></p>` : ''}`; }
