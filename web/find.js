// "여행 찾기": the years of Google Photos and the trips found in them. Nothing is looked for or made until it is sent to Claude.
let found = null, findTimer = 0;
const md = d => `${+d.slice(5, 7)}월 ${+d.slice(8)}일`;
function span({ start, end }) {
  const n = Math.round((Date.parse(end) - Date.parse(start)) / 864e5);
  return n ? `${md(start)} ~ ${md(end)}, ${n}박 ${n + 1}일` : `${md(start)}, 하루`;
}
const amount = x => [x.photos && `사진 ${x.photos.toLocaleString()}장`, x.videos && `영상 ${x.videos.toLocaleString()}개`].filter(Boolean).join(', ');
const PARTNER = 'partner/PARTNER_ID/'; // photos only the partner has open under this address alone
const google = t => 'https://photos.google.com/' + (t.photo ? (t.partner?.includes(t.photo) ? PARTNER : '') + 'photo/' + encodeURIComponent(t.photo) : 'search/' + encodeURIComponent(`${t.start.slice(0, 4)}년 ${md(t.start)}`));
const tripCard = t => `<li>${t.cover ? `<a href="${google(t)}" target="_blank" rel="noreferrer" aria-label="구글 포토에서 대표 사진 보기"><img src="data/trips/${t.id}.jpg" alt="" loading="lazy"></a>` : `<i>${esc(t.place)}</i>`}<b>${esc(t.title)}${t.sure ? '' : '<span class="maybe">확실하지 않음</span>'}</b><small>${span(t)}${t.from ? ` (${t.from.slice(11)} ~ ${t.to.slice(11)})` : ''}</small><small>${esc([t.place, amount(t), t.partner?.length && `파트너 사진 ${t.partner.length}장 포함`].filter(Boolean).join(' · '))}</small><p>${esc(t.note)}</p>${t.films.length ? `<small>만든 영상: ${t.films.map(f => `<a href="editor.html?v=${esc(f)}">${esc(f)}번</a>`).join(', ')}</small>` : ''}${t.out ? '' : `<button type="button" class="film" data-film="${t.id}" ${t.make ? 'disabled' : ''}>${t.make ? '<span class="spin"></span>만드는 중' : t.films.length ? '새로 하나 더 만들기' : '영상 만들기'}</button>`}
  <div class="links"><a href="${google(t)}" target="_blank" rel="noreferrer">구글 포토에서 보기</a><button type="button" data-trip="${t.id}" data-out="${!t.out}">${t.out ? '되돌리기' : '빼기'}</button></div></li>`;
function showFind(d) {
  if (JSON.stringify(d) === JSON.stringify(found)) return;
  found = d;
  $('#years').innerHTML = d.years.map(y => { const n = y.trips?.filter(t => !t.out).length; return `<li><b>${y.year}</b><small>${amount(y) || '사진 수 모름'}</small><small>${y.run ? '<span class="spin"></span>찾는 중' : y.at ? `후보 ${n}개, ${md(y.at.slice(0, 10))}에 찾음` : '아직 안 찾아봄'}</small><button type="button" data-year="${y.year}" ${y.run ? 'disabled' : ''}>${y.at ? '다시 찾기' : '찾아보기'}</button></li>`; }).join('');
  const all = d.years.filter(y => y.trips), out = all.flatMap(y => y.trips.filter(t => t.out)), open = $('#found details')?.open;
  $('#found').innerHTML = (all.map(y => { const l = y.trips.filter(t => !t.out); return `<h3>${y.year}년 <small>${l.length}개</small></h3>${l.length ? `<ul class="trips">${l.map(tripCard).join('')}</ul>` : '<p class="hint">남은 후보가 없어요.</p>'}`; }).join('') || '<p class="hint">아직 찾은 여행이 없어요. 위에서 해를 골라 주세요.</p>')
    + (out.length ? `<details ${open ? 'open' : ''}><summary>뺀 후보 ${out.length}개</summary><ul class="trips">${out.map(tripCard).join('')}</ul></details>` : '');
  $('#findmsg').textContent = d.at ? `사진 수는 ${md(d.at.slice(0, 10))}에 받아 둔 목록 기준이에요.` : '';
}
async function drawFind() {
  clearTimeout(findTimer);
  try { showFind(await json('api/trips')); } catch (e) { if (!found) $('#findmsg').textContent = `불러오지 못했어요: ${e.message}`; }
  clearTimeout(findTimer); findTimer = setTimeout(() => { if (mode === 'find' && !document.hidden) drawFind(); }, 8000);
}
document.addEventListener('visibilitychange', () => { if (mode === 'find' && !document.hidden) drawFind(); });

const scan = $('#scan'), scanSaid = scan.querySelector('.said');
$('#years').addEventListener('click', e => {
  const y = e.target.dataset.year; if (!y) return;
  scan.dataset.year = y; $('#h-scan').textContent = `${y}년 여행을 찾아볼까요?`; scanSaid.textContent = ''; $('#scango').disabled = false; scan.showModal();
});
scan.addEventListener('click', e => { if (e.target === scan || e.target.closest('[data-close]')) scan.close(); });
$('#scango').addEventListener('click', async () => {
  const y = scan.dataset.year, key = `y${y}${Date.now().toString(36)}`; $('#scango').disabled = true; scanSaid.textContent = '보내는 중이에요.';
  try { await relay.send(scanPrompt(y, key), { id: 'scan', key, text: `${y}년 구글 포토에서 여행 찾기` }); scan.close(); drawFind(); }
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
  $('#tripplans').innerHTML = radios('tripplan', PLANS.map(p => [p.id, p.name.slice(3)]), look.plan); $('#triplen').innerHTML = radios('triplength', OPTS[0][2], look.length);
  $('#tripsplit').innerHTML = splitBox(look, 'trip', chosen.start === chosen.end ? SPLITS.filter(([v]) => v !== '날짜별 1편씩') : SPLITS); $('#h-triplen').textContent = look.episode === WHOLE ? '길이' : '한 편의 길이';
  $('#tripplan').textContent = p.what + (p.need === '추가 설치 없음' ? '' : ` 필요: ${p.need}`);
}
const choose = id => { look = { ...look, ...PLANS.find(p => p.id === id).set, plan: id }; drawTripFilm(); };
$('#found').addEventListener('click', e => {
  const id = e.target.dataset.film; if (!id) return;
  chosen = found.years.flatMap(y => y.trips || []).find(t => t.id === id); look = { ...DEFAULTS, stop: '끝까지 만들고 보여주기' };
  $('#h-tripfilm').textContent = `${chosen.title} 영상 만들기`; $('#tripfilmsub').textContent = `${id.slice(0, 4)}년 ${span(chosen)}`; $('#tripmemo').value = ''; tripSaid.textContent = ''; $('#tripgo').disabled = false;
  choose('ours'); tripFilm.showModal(); tripFilm.querySelector('.rows').scrollTop = 0;
});
tripFilm.addEventListener('change', e => { // not the settings of the "만들기" page
  e.stopPropagation(); const { name, value } = e.target;
  if (name === 'tripplan') { choose(value); tripFilm.querySelector(`[value=${value}]`).focus(); }
  if (name === 'triplength') look.length = value;
  if (name === 'tripparts') look.parts = value;
  if (name === 'tripepisode') { look.episode = value; drawTripFilm(); $('#tripsplit textarea, #tripsplit :checked').focus(); if (value === '직접') $('#tripsplit textarea').focus(); }
});
tripFilm.addEventListener('input', e => { if (e.target.name === 'tripsplit') { look.split = e.target.value; e.stopPropagation(); } });
tripFilm.addEventListener('click', e => { if (e.target === tripFilm || e.target.closest('[data-close]')) tripFilm.close(); });
$('#tripgo').addEventListener('click', async () => {
  const t = chosen, key = `t${t.id.replaceAll('-', '')}${Date.now().toString(36)}`, memo = $('#tripmemo').value.trim();
  if (look.episode === '직접' && !look.split.trim()) { tripSaid.textContent = '몇 편으로 어떻게 나눌지 적어 주세요.'; return $('#tripsplit textarea').focus(); }
  $('#tripgo').disabled = true; tripSaid.textContent = '보내는 중이에요.';
  try { await relay.send(buildPrompt(key, t, { ...look, memo }), { id: 'new', key, text: `${t.title} 영상 만들기${memo ? `: ${memo}` : ''}` }); tripFilm.close(); drawFind(); }
  catch (err) { tripSaid.textContent = err.message; $('#tripgo').disabled = false; }
});
