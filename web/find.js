// "Find trips": the years of Google Photos and the trips found in them. Nothing is looked for or made until it is sent to Claude.
let found = null, findTimer = 0;
const md = d => new Date(d.slice(0, 10) + 'T00:00').toLocaleDateString(LANG, { month: 'short', day: 'numeric' });
function span({ start, end }) {
  const n = Math.round((Date.parse(end) - Date.parse(start)) / 864e5);
  return n ? T('{0} ~ {1}, {2}', md(start), md(end), T('{0} night{s}', n)) : T('{0}, one day', md(start));
}
const amount = x => [x.photos && T('{0} photo{s}', x.photos.toLocaleString()), x.videos && T('{0} video{s}', x.videos.toLocaleString())].filter(Boolean).join(', ');
const PARTNER = 'partner/PARTNER_ID/'; // photos only the partner has open under this address alone
const google = t => 'https://photos.google.com/' + (t.photo ? (t.partner?.includes(t.photo) ? PARTNER : '') + 'photo/' + encodeURIComponent(t.photo) : 'search/' + encodeURIComponent(T('{1}, {0}', t.start.slice(0, 4), md(t.start))));
const tripCard = t => `<li>${t.cover ? `<a href="${google(t)}" target="_blank" rel="noreferrer" aria-label="${T('See the main photo in Google Photos')}"><img src="data/trips/${t.id}.jpg" alt="" loading="lazy"></a>` : `<i>${esc(t.place)}</i>`}<b>${esc(t.title)}${t.sure ? '' : `<span class="maybe">${T('Not sure')}</span>`}</b><small>${span(t)}${t.from ? ` (${t.from.slice(11)} ~ ${t.to.slice(11)})` : ''}</small><small>${esc([t.place, amount(t), t.partner?.length && T('with {0} photo{s} from the partner', t.partner.length)].filter(Boolean).join(' · '))}</small><p>${esc(t.note)}</p>${t.films.length ? `<small>${T('Films made:')} ${t.films.map(f => `<a href="editor.html?v=${esc(f)}">${T('Film {0}', esc(f))}</a>`).join(', ')}</small>` : ''}${t.out ? '' : `<button type="button" class="film" data-film="${t.id}" ${t.make ? 'disabled' : ''}>${t.make ? '<span class="spin"></span>' + T('Making') : t.films.length ? T('Make another') : T('Make a film')}</button>`}
  <div class="links"><a href="${google(t)}" target="_blank" rel="noreferrer">${T('Open in Google Photos')}</a><button type="button" data-trip="${t.id}" data-out="${!t.out}">${t.out ? T('Put back') : T('Leave out')}</button></div></li>`;
function showFind(d) {
  if (JSON.stringify(d) === JSON.stringify(found)) return;
  found = d;
  $('#years').innerHTML = d.years.map(y => { const n = y.trips?.filter(t => !t.out).length; return `<li><b>${y.year}</b><small>${amount(y) || T('Number of photos unknown')}</small><small>${y.run ? '<span class="spin"></span>' + T('Searching') : y.at ? T('{0} trip{s}, searched {1}', n, md(y.at)) : T('Not searched yet')}</small><button type="button" data-year="${y.year}" ${y.run ? 'disabled' : ''}>${y.at ? T('Search again') : T('Search')}</button></li>`; }).join('');
  const all = d.years.filter(y => y.trips), out = all.flatMap(y => y.trips.filter(t => t.out)), open = $('#found details')?.open;
  $('#found').innerHTML = (all.map(y => { const l = y.trips.filter(t => !t.out); return `<h3>${y.year} <small>${T('{0} trip{s}', l.length)}</small></h3>${l.length ? `<ul class="trips">${l.map(tripCard).join('')}</ul>` : `<p class="hint">${T('No trips left.')}</p>`}`; }).join('') || `<p class="hint">${T('No trips found yet. Choose a year above.')}</p>`)
    + (out.length ? `<details ${open ? 'open' : ''}><summary>${T('{0} trip{s} left out', out.length)}</summary><ul class="trips">${out.map(tripCard).join('')}</ul></details>` : '');
  $('#findmsg').textContent = d.at ? T('Photo counts are from the list saved on {0}.', md(d.at)) : '';
}
async function drawFind() {
  clearTimeout(findTimer);
  try { showFind(await json('api/trips')); } catch (e) { if (!found) $('#findmsg').textContent = T('Could not load: {0}', e.message); }
  clearTimeout(findTimer); findTimer = setTimeout(() => { if (mode === 'find' && !document.hidden) drawFind(); }, 8000);
}
document.addEventListener('visibilitychange', () => { if (mode === 'find' && !document.hidden) drawFind(); });

const scan = $('#scan'), scanSaid = scan.querySelector('.said');
$('#years').addEventListener('click', e => {
  const y = e.target.dataset.year; if (!y) return;
  scan.dataset.year = y; $('#h-scan').textContent = T('Search for trips in {0}?', y); scanSaid.textContent = ''; $('#scango').disabled = false; scan.showModal();
});
scan.addEventListener('click', e => { if (e.target === scan || e.target.closest('[data-close]')) scan.close(); });
$('#scango').addEventListener('click', async () => {
  const y = scan.dataset.year, key = `y${y}${Date.now().toString(36)}`; $('#scango').disabled = true; scanSaid.textContent = T('Sending.');
  try { await relay.send(scanPrompt(y, key), { id: 'scan', key, text: T('Find the trips of {0} in Google Photos', y) }); scan.close(); drawFind(); }
  catch (err) { scanSaid.textContent = err.message; $('#scango').disabled = false; }
});
$('#found').addEventListener('click', async e => {
  const { trip: id, out } = e.target.dataset; if (!id) return;
  try { const r = await fetch('api/trips', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, out: out === 'true' }) }), d = await r.json(); if (!r.ok) throw new Error(d.error); showFind(d); }
  catch (err) { $('#findmsg').textContent = err.message; }
});

/* ---------- a film of a trip that was found ---------- */
const tripFilm = $('#tripfilm'), tripSaid = tripFilm.querySelector('.said'); let chosen = null, look = {};
function drawTripFilm() {
  const p = PLANS.find(p => p.id === look.plan);
  $('#tripplans').innerHTML = radios('tripplan', PLANS.map(p => [p.id, p.name]), look.plan); $('#triplen').innerHTML = radios('triplength', OPTS[0][2], look.length);
  $('#tripsplit').innerHTML = splitBox(look, 'trip', chosen.start === chosen.end ? SPLITS.filter(([v]) => v !== DAYS) : SPLITS); $('#h-triplen').textContent = look.episode === WHOLE ? T('Length') : T('Length of each film');
  $('#tripplan').textContent = T(p.what) + (p.need ? ` ${T('Needs {0}', T(p.need))}.` : '');
}
const choose = id => { look = { ...look, ...PLANS.find(p => p.id === id).set, plan: id }; drawTripFilm(); };
$('#found').addEventListener('click', e => {
  const id = e.target.dataset.film; if (!id) return;
  chosen = found.years.flatMap(y => y.trips || []).find(t => t.id === id); look = { ...DEFAULTS, stop: 'Finish it, then show me' };
  $('#h-tripfilm').textContent = T('Make a film: {0}', chosen.title); $('#tripfilmsub').textContent = `${id.slice(0, 4)}: ${span(chosen)}`; $('#tripmemo').value = ''; tripSaid.textContent = ''; $('#tripgo').disabled = false;
  choose('ours'); tripFilm.showModal(); tripFilm.querySelector('.rows').scrollTop = 0;
});
tripFilm.addEventListener('change', e => { // not the settings of the "Create" page
  e.stopPropagation(); const { name, value } = e.target;
  if (name === 'tripplan') { choose(value); tripFilm.querySelector(`[value=${value}]`).focus(); }
  if (name === 'triplength') look.length = value;
  if (name === 'tripparts') look.parts = value;
  if (name === 'tripepisode') { look.episode = value; drawTripFilm(); $('#tripsplit textarea, #tripsplit :checked').focus(); if (value === OWN) $('#tripsplit textarea').focus(); }
});
tripFilm.addEventListener('input', e => { if (e.target.name === 'tripsplit') { look.split = e.target.value; e.stopPropagation(); } });
tripFilm.addEventListener('click', e => { if (e.target === tripFilm || e.target.closest('[data-close]')) tripFilm.close(); });
$('#tripgo').addEventListener('click', async () => {
  const t = chosen, key = `t${t.id.replaceAll('-', '')}${Date.now().toString(36)}`, memo = $('#tripmemo').value.trim();
  if (look.episode === OWN && !look.split.trim()) { tripSaid.textContent = T('Please write how to split it.'); return $('#tripsplit textarea').focus(); }
  $('#tripgo').disabled = true; tripSaid.textContent = T('Sending.');
  try { await relay.send(buildPrompt(key, t, { ...look, memo }), { id: 'new', key, text: `${T('Make a film: {0}', t.title)}${memo ? `: ${memo}` : ''}` }); tripFilm.close(); drawFind(); }
  catch (err) { tripSaid.textContent = err.message; $('#tripgo').disabled = false; }
});
