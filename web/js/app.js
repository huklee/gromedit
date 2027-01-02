const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
const parse = k => { try { return JSON.parse(read(k)) || {}; } catch { return {}; } };
const json = async u => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${u} (${r.status})`); return r.json(); };
const HINTS = [T('Leave out scenes with big faces'), T('Lots of eating'), T('Mostly views'), T('Mostly scenes with both of us')];
let mode = 'list';

/* ---------- the list ---------- */
let list = [], listTimer = 0, listed = '', edits = null, picking = false;
const picked = new Set();
async function drawList() {
  clearTimeout(listTimer);
  const got = await json('api/projects').catch(() => null); listTimer = setTimeout(() => { if (mode === 'list' && !document.hidden) drawList(); }, 8000);
  if (!got && listed) return;
  edits = got; if (edits) list = list.filter(d => edits.some(p => p.id === d.id)); // deleted on another device
  showList();
}
function showList() {
  const html = [...list].reverse().map(d => { const p = edits?.find(p => p.id === d.id); return `${picking ? `<button type="button" class="card" data-id="${d.id}">` : `<div class="card" data-id="${d.id}"><a draggable="false" ${p?.youtube ? `href="https://youtu.be/${esc(p.youtube)}" target="_blank" rel="noopener"` : `href="editor.html?v=${d.id}"`}>`}<img draggable="false" src="data/samples/${d.id}.jpg?v=${d.version}" alt="" loading="lazy"><b><span class="no">${d.id}</span>${esc(d.name)}</b><small>${esc(d.trip)}, ${at(d.seconds)}</small>${p && p.rev !== p.exported ? `<small class="new">${T('Has changes that are not in the finished film')}</small>` : ''}${p?.ai.run ? `<small><span class="spin"></span>${T('Claude is working')}</small>` : ''}${picking ? '' : `${p?.youtube ? `${p.newer ? `<span class="newer" role="img" aria-label="${T('Edited after the upload')}">!</span>` : ''}<svg class="yt" viewBox="0 0 28 20" role="img" aria-label="${T('Play on YouTube')}"><rect width="28" height="20" rx="5" fill="#f03"/><path d="M11 5.5v9l8-4.5z" fill="#fff"/></svg>` : ''}</a><button type="button" class="more" aria-label="${T('Menu of film {0}', d.id)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4z"/></svg></button>`}${p?.ai.unseen ? `<span class="dot" role="img" aria-label="${T('Has new changes')}"></span>` : ''}${picking ? '<i class="tick"></i></button>' : '</div>'}`; }).join('') || `<p>${T('No films yet. Start one on the Create page.')}</p>`;
  if (html !== listed) $('#list').innerHTML = listed = html;
  for (const id of picked) if (!list.some(d => d.id === id)) picked.delete(id);
  mark();
}
/* choosing videos to delete: hold one down, or the button above the list */
function mark() {
  if (picking) document.querySelectorAll('#list .card').forEach(c => c.setAttribute('aria-pressed', picked.has(c.dataset.id)));
  $('#pickbar').hidden = !picking; $('#pick').hidden = !list.length; $('#pick').textContent = picking ? T('Cancel') : T('Select');
  $('#picksum').textContent = picked.size ? T('{0} selected', picked.size) : T('Tap the films to delete'); $('#pickdel').disabled = !picked.size;
  $('#listhint').textContent = picking ? T('Tap to select or unselect.') : T('Tap to open YouTube or the editor. Hold to select several.');
}
function pickMode(on, id) { picking = on; picked.clear(); if (id) picked.add(id); showList(); }
let film1 = null; const linked = () => edits?.find(p => p.id === film1.id)?.youtube; // the video whose menu is open
let hold = 0, held = false, down = null; const letGo = () => clearTimeout(hold);
$('#list').addEventListener('pointerdown', e => {
  const c = e.target.closest('.card'); held = false; letGo(); if (!c || picking || e.button || e.target.closest('.more')) return;
  down = e; hold = setTimeout(() => { held = true; pickMode(true, c.dataset.id); }, 500);
});
$('#list').addEventListener('pointermove', e => { if (down && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 10) letGo(); });
for (const e of ['pointerup', 'pointercancel', 'scroll']) document.addEventListener(e, letGo, true);
$('#list').addEventListener('contextmenu', e => { if (e.pointerType === 'touch' || held) e.preventDefault(); }); // Android opens its link menu on the same gesture
$('#list').addEventListener('click', e => {
  if (held) { held = false; return e.preventDefault(); } // letting go after holding is not a tap
  const c = e.target.closest('.card'); if (!c) return;
  if (!picking) {
    const p = edits?.find(p => p.id === c.dataset.id), more = e.target.closest('.more');
    if (!more && !(p?.youtube && p.newer && !p.ai.run)) return; // the card itself is a link
    film1 = list.find(d => d.id === c.dataset.id);
    if (!more) { e.preventDefault(); $('#h-newer').innerHTML = `<span class="no">${film1.id}</span>${esc(film1.name)}`; $('#newersee').href = `https://youtu.be/${p.youtube}`; return $('#newer').showModal(); }
    $('#h-menu').innerHTML = `<span class="no">${film1.id}</span>${esc(film1.name)}`;
    $('#menuedit').href = `editor.html?v=${film1.id}`; $('#menukeep').href = `keep.html?v=${film1.id}`; $('#menuup').textContent = linked() ? T('Upload to YouTube again') : T('Upload to YouTube'); return $('#menu').showModal();
  }
  const { id } = c.dataset; if (!picked.delete(id)) picked.add(id); mark();
});
for (const b of [$('#menu'), $('#upload'), $('#newer')]) b.addEventListener('click', e => { if (e.target === b || e.target.closest('[data-close]')) b.close(); });
$('#menudel').addEventListener('click', () => { $('#menu').close(); pickMode(true, film1.id); $('#pickdel').click(); });
/* uploading: Claude does it in the signed-in browser and puts the link here */
const upSaid = $('#upload .said'), upGo = $('#upgo'); let shown = 'Private';
$('#newersee').addEventListener('click', () => $('#newer').close());
for (const b of [$('#menuup'), $('#newerup')]) b.addEventListener('click', () => {
  $('#menu').close(); $('#newer').close(); shown = 'Private'; upSaid.textContent = ''; upGo.disabled = false;
  $('#h-upload').textContent = T(linked() ? 'Upload film {0} to YouTube again' : 'Upload film {0} to YouTube', film1.id); $('#upwho').innerHTML = radios('upwho', ['Private', 'Unlisted', 'Public'], shown);
  $('#upold').hidden = !linked(); $('#upload').showModal();
});
$('#upload').addEventListener('change', e => { shown = e.target.value; e.stopPropagation(); });
upGo.addEventListener('click', async () => {
  upGo.disabled = true; upSaid.textContent = T('Sending.'); const { id, name, trip } = film1, key = Date.now().toString(36);
  try { await relay.send(uploadPrompt({ id, name, trip }, shown, linked(), key), { id, key, text: `${linked() ? T('Upload to YouTube again') : T('Upload to YouTube')} (${T(shown)})` }); $('#upload').close(); await drawList(); $('#listhint').textContent = T('Claude is uploading film {0}. The YouTube icon appears when it is done.', id); }
  catch (e) { upSaid.textContent = e.message; upGo.disabled = false; }
});
$('#pick').addEventListener('click', () => pickMode(!picking));
addEventListener('keydown', e => { if (e.key === 'Escape' && picking && !document.querySelector('dialog[open]')) pickMode(false); });

const del = $('#del'), delGo = $('#delgo'); let sure = false;
function askDelete(second) { // asked twice
  const films = list.filter(d => picked.has(d.id)), one = films.length === 1; sure = second;
  $('#h-del').textContent = second ? T(one ? 'Really delete this film?' : 'Really delete {0} films?', films.length) : T(one ? 'Delete this film?' : 'Delete {0} films?', films.length);
  $('#delbody').innerHTML = second ? `<p>${T('This is the last question. The next tap removes it from the list.')}</p>` : `<ul>${films.map(d => `<li><span class="no">${d.id}</span>${esc(d.name)}</li>`).join('')}</ul><p class="hint">${T('The finished film, the edit and its history go to the Trash of this computer. Original photos and videos and anything on YouTube stay.')}</p>`;
  delGo.textContent = second ? T('Yes, delete') : T('Move to Trash'); del.querySelector('.said').textContent = '';
  delGo.disabled = second; if (second) setTimeout(() => { delGo.disabled = false; }, 700); // so a double tap does not answer both questions
}
$('#pickdel').addEventListener('click', () => { askDelete(false); del.showModal(); });
del.addEventListener('click', e => { if (e.target === del || e.target.closest('[data-close]')) del.close(); });
delGo.addEventListener('click', async () => {
  if (!sure) return askDelete(true);
  const ids = [...picked], said = del.querySelector('.said'); delGo.disabled = true; said.textContent = T('Deleting.');
  try {
    const r = await fetch('api/projects/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }), d = await r.json(); if (!r.ok) throw new Error(d.error);
    list = list.filter(d => !ids.includes(d.id)); del.close(); pickMode(false); drawNew(); $('#listhint').textContent = T('Deleted {0} film{s}. You can find them in the Trash of this computer.', ids.length);
  } catch (e) { said.textContent = e.message; delGo.disabled = false; drawList(); }
});
for (const e of ['pageshow', 'visibilitychange']) (e === 'pageshow' ? window : document).addEventListener(e, () => { if (list.length && mode === 'list' && !document.hidden) drawList(); });
async function like(id) { // from the editor: a new film in the manner of this one
  const film = list.find(d => d.id === id), t = film && index.find(t => t.name.slice(0, 4) === film.trip.slice(0, 4));
  if (!film) return;
  if (t) await select(t.slug);
  Object.assign(state, plain(film.set || {}), { plan: 'ours', part: film.part || 'all', ref: { id: film.id, name: film.name } });
  drawNew(); setMode('new');
}

/* ---------- a new film ---------- */
let loadToken = 0;
const persist = () => { store('trip:' + current, JSON.stringify(state)); store('trip', current); store('newPath', newPath); };
const radios = (name, values, on) => `<div class="seg wrap" role="radiogroup">${values.map(x => { const [val, label] = Array.isArray(x) ? x : [x, x]; return `<label><input type="radio" name="${name}" value="${esc(val)}" ${val === on ? 'checked' : ''}><span>${esc(T(label))}</span></label>`; }).join('')}</div>`;
const splitBox = (s, pre = '', all = SPLITS) => radios(pre + 'episode', all, s.episode) + (s.episode === SERIES || s.episode === THEMES ? radios(pre + 'parts', PARTS, s.parts) : '')
  + (s.episode === OWN ? `<textarea name="${pre}split" rows="3" maxlength="1000" aria-label="${T('How to split it')}" placeholder="${T('Example: one film of the food, one of the walks, one 60-second highlight')}">${esc(s.split)}</textarea>` : `<p class="hint">${SPLIT[s.episode](s)[0]}</p>`);
const NEXT = { auto: 'must', must: 'drop', drop: 'auto' }, PICK = { auto: T('Automatic'), must: T('Must use'), drop: T('Leave out') };

function drawNew() {
  if (state.ref && !list.some(d => d.id === state.ref.id)) state.ref = null; // that video was deleted
  const cover = t => list.findLast(d => d.trip.slice(0, 4) === t.name.slice(0, 4));
  $('#trips').innerHTML = index.map(t => { const c = cover(t); return `<label class="card"><input type="radio" name="trip" value="${esc(t.slug)}" ${t.slug === current ? 'checked' : ''}>${c ? `<img src="data/samples/${c.id}.jpg?v=${c.version}" alt="">` : '<i></i>'}<b>${esc(t.name)}</b><small>${T('{0} video{s}', t.videos)}${t.photos ? `, ${T('{0} photo{s}', t.photos)}` : ''}</small></label>`; }).join('')
    + `<label class="card"><input type="radio" name="trip" value="${NEW}" ${current === NEW ? 'checked' : ''}><i>+</i><b>${T('New trip')}</b><small>${T('Upload photos and videos')}</small></label>`;
  $('#newbox').hidden = current !== NEW; drawUp();
  const parts = trip ? [...new Set(trip.items.map(r => r.part))] : [];
  $('#facts').innerHTML = parts.length > 1 ? `<p class="hint">${T('This folder has more than one visit. Choose the dates to use.')}</p>` + radios('part', [['all', 'Everything'], ...parts.map(p => [String(p), dates(trip.items.filter(r => r.part === p))])], state.part) : '';
  $('#plans').innerHTML = PLANS.map(p => `<div class="plan"><label><input type="radio" name="plan" value="${p.id}" ${p.id === state.plan ? 'checked' : ''}><img src="data/plans/${p.id}.jpg" alt=""><b>${T(p.name)}</b><span>${T(p.what)}</span><small>${p.need ? T('Needs {0}', T(p.need)) : T('Ready to start')}</small></label><button type="button" data-plan="${p.id}" aria-label="${T('Example and details of {0}', T(p.name))}">${T('See example')}</button></div>`).join('');
  $('#len').innerHTML = radios('length', OPTS[0][2], state.length);
  $('#split').innerHTML = splitBox(state);
  $('#opts').innerHTML = [...OPTS.slice(1), ...OPTS2].map(([k, label, vals]) => `<fieldset><legend>${T(label)}</legend>${radios(k, vals, state[k])}</fieldset>`).join('')
    + `<div class="field" id="bgmbox" ${state.audio === 'Mostly natural sound' ? 'hidden' : ''}><label for="bgm">${T('Path of the music file')}</label><input id="bgm" type="text" value="${esc(state.bgm)}" placeholder="${T('If empty, Claude asks you first')}" spellcheck="false"></div>`;
  drawClips(); drawAsk();
}
function drawClips() {
  $('#clipsec').hidden = !trip;
  if (!trip) return;
  $('#clips').innerHTML = items().map(r => {
    const p = pick(r), n = notes[r.name]?.note || r.name, f = r.frames[Math.floor(r.frames.length / 2)];
    return `<button type="button" class="clip" data-name="${esc(r.name)}" data-pick="${p}" ${f ? '' : 'disabled'}>${f ? `<img loading="lazy" alt="" src="data/${encodeURIComponent(trip.slug)}/${f[0]}">` : '<i></i>'}<em>${PICK[p]}</em><b>${esc(n)}</b><small>${T('Day {0}', r.day)} ${r.time.slice(11, 16)}, ${r.kind === 'video' ? mmss(r.seconds) : T('Photo')}</small></button>`;
  }).join('');
}
async function select(slug) {
  const token = ++loadToken;
  let t = null, n = {};
  if (slug !== NEW) {
    const base = `data/${encodeURIComponent(slug)}/`;
    [t, n] = await Promise.all([json(base + 'scan.json'), json(base + 'notes.json').catch(() => ({}))]);
  }
  if (token !== loadToken) return; // a newer choice won
  current = slug; trip = t; notes = n;
  const saved = parse('trip:' + slug);
  state = { ...DEFAULTS, ...PLANS[0].set, ...plain(saved), picks: { ...saved.picks } };
  drawNew();
}
$('#clips').addEventListener('click', e => {
  const b = e.target.closest('.clip');
  if (!b) return;
  const p = NEXT[b.dataset.pick];
  state.picks[b.dataset.name] = b.dataset.pick = p; b.querySelector('em').textContent = PICK[p]; drawAsk();
});
$('#reset').addEventListener('click', () => { for (const r of items()) delete state.picks[r.name]; drawClips(); drawAsk(); });

/* ---------- examples of the styles ---------- */
const about = $('#about'), film = about.querySelector('video');
$('#plans').addEventListener('click', e => {
  const p = PLANS.find(p => p.id === e.target.dataset.plan); if (!p) return;
  const { fit, flow, tip } = p.more, set = [['Length', p.set.length], ['Cut speed', p.set.pace], ['Sound', p.set.audio], ['Captions', p.set.caption], ['What it needs', p.need || 'Nothing, ready to start']];
  $('#h-about').textContent = T(p.name); film.poster = `data/plans/${p.id}.jpg`; film.src = `data/plans/${p.id}.mp4`;
  $('#aboutbody').innerHTML = `<p>${T(p.what)}</p><p><b>${T('Good when')}</b> ${T(fit)}</p><h3>${T('How it goes')}</h3><ol>${flow.map(x => `<li>${T(x)}</li>`).join('')}</ol><h3>${T('Settings it starts with')}</h3><dl>${set.map(([k, v]) => `<dt>${T(k)}</dt><dd>${T(v)}</dd>`).join('')}</dl><p class="hint">${T(tip)} ${T('You can change the length, sound and other settings after choosing it.')}</p>`;
  about.dataset.plan = p.id; about.showModal(); $('#aboutbody').parentElement.scrollTop = 0; film.play().catch(() => {});
});
about.addEventListener('close', () => { film.pause(); film.removeAttribute('src'); film.load(); });
about.addEventListener('click', e => { if (e.target === about || e.target.closest('[data-close]')) about.close(); });
$('#useplan').addEventListener('click', () => { about.close(); document.querySelector(`[name=plan][value=${about.dataset.plan}]`).click(); });

/* ---------- uploading photos and videos ---------- */
let up = parse('upload'), sending = null, left = [], skipped = []; // up: { dir, n } the folder these go to; left: files that did not arrive
if (!up.dir) up = null;
const keepUp = () => store('upload', JSON.stringify(up || {}));
const post = async body => { const r = await fetch('api/uploads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json(); if (!r.ok) throw new Error(d.error); return d; };
const place = d => { up = { n: 0, ...up, dir: d.dir }; newPath = $('#newpath').value = d.path; $('#upname').value = d.dir; keepUp(); };
function forget() { up = null; left = []; skipped = []; newPath = $('#newpath').value = $('#upname').value = ''; keepUp(); drawUp(); drawAsk(); }
function drawUp() {
  $('#up').disabled = $('#upname').disabled = $('#newpath').disabled = !!sending;
  $('#up').lastChild.data = up && current === NEW ? T('Upload more') : T('Upload photos and videos');
  $('#uplist').innerHTML = sending ? `<p>${T('Uploading {0}/{1}', sending.at, sending.of)} <small>${esc(sending.name)}</small></p><progress max="1" value="${sending.done}" aria-label="${T('Upload progress')}"></progress><p class="hint">${T('Keep this page open until it is done.')}</p>`
    : (up ? `<p>${T('{0} uploaded.', up.n)} <button type="button" class="text" data-up="forget">${T('Start over')}</button></p>` : '')
      + (left.length ? `<p class="bad">${esc(T('{0} not uploaded: {1}', left.length, left.why))} <button type="button" class="text" data-up="again">${T('Try again')}</button></p>` : '')
      + (skipped.length ? `<p class="bad">${esc(T('Left out because the files cannot be used: {0}', skipped.join(', ')))}</p>` : '');
}
const putFile = (to, f, on) => new Promise((ok, no) => { // fetch cannot tell how much has been sent
  const x = new XMLHttpRequest(); x.open('PUT', `api/${to}/${encodeURIComponent(f.name.replaceAll('/', ' '))}`);
  x.setRequestHeader('Content-Type', 'application/octet-stream'); x.setRequestHeader('X-Modified', f.lastModified);
  x.upload.onprogress = e => on(e.loaded);
  x.onload = () => { if (x.status === 200) return ok(); let why; try { why = JSON.parse(x.responseText).error; } catch { /* not from our server */ } no(Object.assign(new Error(why || T('Server error {0}', x.status)), { status: x.status })); };
  x.onerror = () => no(new Error(T('The connection was lost'))); x.send(f);
});
async function sendFiles(files) {
  if (sending || !files.length) return;
  sending = { at: 1, of: files.length, name: '', done: 0 }; left = []; skipped = [];
  let lock; navigator.wakeLock?.request('screen').then(l => { if (sending) lock = l; else l.release(); }, () => {}); // a phone that sleeps stops sending
  const all = files.reduce((a, f) => a + f.size, 0) || 1; let sent = 0;
  try {
    if (current !== NEW) await select(NEW); else drawNew();
    drawAsk();
    if (!up) place(await post({ name: $('#upname').value }));
    for (const [n, f] of files.entries()) {
      Object.assign(sending, { at: n + 1, name: f.name }); drawUp();
      try { await putFile(`uploads/${encodeURIComponent(up.dir)}`, f, b => { sending.done = (sent + b) / all; const p = $('#uplist progress'); if (p) p.value = sending.done; }); up.n++; keepUp(); }
      catch (e) { if (e.status === 415) skipped.push(f.name); else { left = files.slice(n); left.why = e.message; break; } }
      sent += f.size; sending.done = sent / all;
    }
  } catch (e) { left = files; left.why = e.message; }
  sending = null; lock?.release(); drawUp(); drawAsk();
}
$('#up').addEventListener('click', () => $('#files').click());
$('#files').addEventListener('change', e => { const l = [...e.target.files]; e.target.value = ''; sendFiles(l); });
$('#uplist').addEventListener('click', e => { const a = e.target.dataset.up; if (a === 'again') sendFiles(left); if (a === 'forget') forget(); });
$('#upname').addEventListener('change', async e => { if (up && !sending) try { place(await post({ dir: up.dir, name: e.target.value })); drawAsk(); } catch (err) { $('#status').textContent = err.message; } });
addEventListener('beforeunload', e => { if (sending || $('#songup').disabled) e.preventDefault(); });

/* ---------- songs of my own ---------- */
async function drawSongs() {
  const l = (await json('data/library.json')).music.filter(m => m.mine);
  $('#songs').innerHTML = l.map(m => `<li><b>${esc(m.name)}</b><audio controls preload="none" src="data/media/music/${m.key}.m4a" aria-label="${esc(T('Listen to {0}', m.name))}"></audio></li>`).join('');
}
$('#songup').addEventListener('click', () => $('#songfiles').click());
$('#songfiles').addEventListener('change', async e => {
  const files = [...e.target.files], bad = [], say = s => { $('#songmsg').textContent = s; }; e.target.value = ''; if (!files.length) return;
  $('#songup').disabled = true;
  for (const [n, f] of files.entries()) {
    say(`${T('Uploading {0}/{1}', n + 1, files.length)} ${f.name}`);
    try { await putFile('music', f, b => { if (b >= f.size) say(T('Evening out the volume of {0}', f.name)); }); await drawSongs(); } catch (err) { bad.push(`${f.name} (${err.message})`); }
  }
  $('#songup').disabled = false;
  say([files.length > bad.length && T('{0} song{s} added.', files.length - bad.length), bad.length && T('Not added: {0}', bad.join(', '))].filter(Boolean).join(' '));
});

/* ---------- storage ---------- */
const gb = b => b >= 1e9 ? (b / 1e9).toFixed(1) + 'GB' : Math.round(b / 1e6) + 'MB';
async function drawSize() {
  const s = await json('storage.json'), add = l => l.reduce((a, x) => a + x.bytes, 0), V = add(s.videos), O = add(s.trips);
  const rows = (l, head) => { const max = Math.max(...l.map(x => x.bytes)); return l.sort((a, b) => b.bytes - a.bytes).map(x => `<li>${head(x)}<span class="amt">${gb(x.bytes)}</span><i style="width:${x.bytes / max * 100}%"></i></li>`).join(''); };
  $('#sum').innerHTML = `<b>${gb(V)}</b> ${T('{0} film{s}', s.videos.length)}`;
  const parts = [['done', T('Finished films'), V], ['work', T('Editor previews and temporary cuts'), s.work], ['orig', T('Original trip folders'), O], ['else', T('Other files'), Math.max(0, s.total - s.free - V - O - s.work)], ['free', T('Free space'), s.free]];
  $('#disk').innerHTML = parts.map(([k, , b]) => `<i class="${k}" style="flex-grow:${b / s.total}"></i>`).join('');
  $('#key').innerHTML = parts.map(([k, l, b]) => `<li><i class="${k}"></i>${l}<b>${gb(b)}</b></li>`).join('');
  $('#each').innerHTML = rows(s.videos, x => { const d = list.find(d => d.id === x.id); return `<a href="editor.html?v=${esc(x.id)}"><span class="no">${esc(x.id)}</span>${esc(d ? d.name : T('Film not in the list'))}</a>`; });
  $('#orig').innerHTML = rows(s.trips, x => `<span>${esc(x.name)}</span>`);
}

/* ---------- sending the request ---------- */
function drawAsk() {
  const memo = $('#memo');
  if (mode !== 'new' || !current) return;
  if (memo.value !== state.memo) memo.value = state.memo || '';
  memo.style.height = 'auto'; memo.style.height = memo.scrollHeight + 'px';
  const c = counts(); let blocked = '';
  if (trip) $('#cliphint').textContent = [T('Claude chooses from {0} scene{s}.', c.auto.length + c.must.length), c.must.length && T('{0} must be used.', c.must.length), c.drop.length && T('{0} left out.', c.drop.length)].filter(Boolean).join(' ');
  if (current === NEW && sending) blocked = T('Uploading. You can create the film when it is done.');
  else if (current === NEW && !newPath.trim()) blocked = T('Please upload photos or videos first.');
  else if (trip && !c.must.length && !c.auto.length) blocked = T('Please keep at least one scene.');
  else if (state.episode === OWN && !state.split.trim()) blocked = T('Please write how to split it.');
  persist();
  $('#marks').innerHTML = state.ref ? `<button type="button" data-unref="1" aria-label="${T('Do not follow film {0}', state.ref.id)}">${T('Like film {0}', state.ref.id)} ×</button>` : '';
  $('#asks').innerHTML = HINTS.map(a => `<button type="button" data-hint="${esc(a)}" aria-pressed="${state.memo.includes(a)}">${esc(a)}</button>`).join('');
  $('#send').disabled = !!blocked; $('#status').textContent = blocked;
}
$('#chips').addEventListener('click', e => {
  const { hint } = e.target.dataset;
  if (e.target.dataset.unref) { state.ref = null; drawAsk(); }
  if (hint) { const l = state.memo.split('\n').filter(Boolean); state.memo = (l.includes(hint) ? l.filter(x => x !== hint) : [...l, hint]).join('\n'); drawAsk(); }
});
$('#memo').addEventListener('input', e => { state.memo = e.target.value; drawAsk(); });
let askKey = '';
async function copy() {
  let ok = true;
  try { await navigator.clipboard.writeText($('#prompt').textContent); } catch { ok = false; getSelection().selectAllChildren($('#prompt')); }
  $('#h-sheet').textContent = ok ? T('Request copied') : T('Please copy the text below');
  $('#sheetsub').textContent = ok ? T('Send it to Claude now, or paste it into a chat.') : T('Copying is blocked, so the text is selected for you.');
}
$('#ask').addEventListener('submit', e => {
  e.preventDefault();
  askKey = Date.now().toString(36); $('#prompt').textContent = buildPrompt(askKey);
  $('#relay').disabled = false; $('#sheet').showModal(); $('#prompt').scrollTop = 0; copy();
});
$('#setup').addEventListener('click', () => relay.settings());
$('#relay').addEventListener('click', async () => {
  $('#relay').disabled = true; $('#sheetsub').textContent = T('Sending.'); // stays off once sent, so a second tap cannot send it twice
  const isNew = current === NEW;
  try { await relay.send($('#prompt').textContent, { id: 'new', key: askKey, text: [trip?.name || newPath, state.memo.trim()].filter(Boolean).join(': ').slice(0, 4000) }); $('#h-sheet').textContent = T('Sent to Claude'); $('#sheetsub').textContent = T('You can follow it in the queue at the upper right.'); if (isNew) forget(); }
  catch (e) { $('#relay').disabled = false; $('#h-sheet').textContent = T('Could not send it'); $('#sheetsub').textContent = e.message; }
});
$('#copy').addEventListener('click', copy);
$('#close').addEventListener('click', () => $('#sheet').close());
$('#sheet').addEventListener('click', e => { if (e.target === $('#sheet')) $('#sheet').close(); });
$('#save').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([$('#prompt').textContent], { type: 'text/markdown' }));
  a.download = `vlog-${trip ? trip.slug : 'new'}.md`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

function setMode(m) {
  if (picking) pickMode(false);
  mode = m; document.body.dataset.mode = m;
  $('#shelf').hidden = m !== 'list'; $('#new').hidden = m !== 'new'; $('#size').hidden = m !== 'size'; $('#find').hidden = m !== 'find'; $('#music').hidden = m !== 'music'; $('#ask').hidden = m !== 'new';
  document.querySelectorAll('[name=mode]').forEach(r => { r.checked = r.value === m; });
  scrollTo(0, 0);
  if (m === 'list' && list.length) drawList();
  if (m === 'find') drawFind();
  if (m === 'music') drawSongs().catch(e => { $('#songmsg').textContent = T('Could not load: {0}', e.message); });
  if (m === 'size') drawSize().catch(e => { $('#sum').textContent = T('Could not read the storage: {0}', e.message); });
  drawAsk();
}
const fail = e => { $('#status').textContent = T('Could not read the data: {0}. Please reload.', e.message); };
document.addEventListener('change', e => {
  const { name, value, type } = e.target;
  if (type !== 'radio') return;
  if (name === 'mode') return setMode(value);
  if (name === 'trip') return void select(value).catch(fail);
  state[name] = value;
  if (name === 'plan') { state.ref = null; Object.assign(state, planOf().set); drawNew(); document.querySelector(`[name=plan][value=${value}]`).focus(); return; }
  if (name === 'audio') $('#bgmbox').hidden = value === 'Mostly natural sound';
  if (name === 'part') drawClips();
  if (name === 'episode') { $('#split').innerHTML = splitBox(state); ($('#split textarea') || $('#split :checked')).focus(); }
  drawAsk();
});
document.addEventListener('input', e => {
  if (e.target.id === 'newpath') { newPath = e.target.value.replace(/^['"]|['"]$/g, ''); up = null; keepUp(); drawUp(); }
  else if (e.target.id === 'bgm') state.bgm = e.target.value;
  else if (e.target.name === 'split') state.split = e.target.value;
  else return;
  drawAsk();
});

(async () => {
  newPath = read('newPath') || ''; $('#newpath').value = newPath; if (up) $('#upname').value = up.dir; $('#ownpath').open = !!newPath && !up;
  [list, index] = await Promise.all([json('data/samples/index.json').catch(() => []), json('data/index.json').catch(() => [])]);
  list.sort((a, b) => a.id.localeCompare(b.id));
  const last = read('trip'), want = new URLSearchParams(location.search);
  if (want.get('v')) return location.replace('editor.html?v=' + encodeURIComponent(want.get('v'))); // links to the old page
  await Promise.all([drawList(), select(index.some(t => t.slug === last) || last === NEW ? last : index.at(-1)?.slug || NEW)]);
  if (want.get('like')) { await like(want.get('like')); history.replaceState(null, '', './'); } else if (want.has('find')) { setMode('find'); history.replaceState(null, '', './'); } else setMode(list.length ? 'list' : 'new');
})().catch(fail);
