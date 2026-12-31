const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
const parse = k => { try { return JSON.parse(read(k)) || {}; } catch { return {}; } };
const json = async u => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${u} (${r.status})`); return r.json(); };
const HINTS = ['얼굴 크게 나온 장면은 빼줘', '먹는 장면을 많이', '풍경 위주로', '둘이 같이 나온 장면 위주로'];
let mode = 'list';

/* ---------- 내 영상 ---------- */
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
  const html = [...list].reverse().map(d => { const p = edits?.find(p => p.id === d.id); return `${picking ? `<button type="button" class="card" data-id="${d.id}">` : `<div class="card" data-id="${d.id}"><a draggable="false" ${p?.youtube ? `href="https://youtu.be/${esc(p.youtube)}" target="_blank" rel="noopener"` : `href="editor.html?v=${d.id}"`}>`}<img draggable="false" src="data/samples/${d.id}.jpg?v=${d.version}" alt="" loading="lazy"><b><span class="no">${d.id}</span>${esc(d.name)}</b><small>${esc(d.trip)}, ${at(d.seconds)}</small>${p && p.rev !== p.exported ? '<small class="new">완성 영상에 안 들어간 수정 있음</small>' : ''}${p?.ai.run ? '<small><span class="spin"></span>Claude가 작업 중</small>' : ''}${picking ? '' : `${p?.youtube ? '<svg class="yt" viewBox="0 0 28 20" role="img" aria-label="유튜브에서 재생"><rect width="28" height="20" rx="5" fill="#f03"/><path d="M11 5.5v9l8-4.5z" fill="#fff"/></svg>' : ''}</a><button type="button" class="more" aria-label="${d.id}번 메뉴"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4z"/></svg></button>`}${p?.ai.unseen ? '<span class="dot" role="img" aria-label="새로 고친 내용 있음"></span>' : ''}${picking ? '<i class="tick"></i></button>' : '</div>'}`; }).join('') || '<p>아직 영상이 없어요. 만들기에서 시작해 보세요.</p>';
  if (html !== listed) $('#list').innerHTML = listed = html;
  for (const id of picked) if (!list.some(d => d.id === id)) picked.delete(id);
  mark();
}
/* choosing videos to delete: hold one down, or the button above the list */
function mark() {
  if (picking) document.querySelectorAll('#list .card').forEach(c => c.setAttribute('aria-pressed', picked.has(c.dataset.id)));
  $('#pickbar').hidden = !picking; $('#pick').hidden = !list.length; $('#pick').textContent = picking ? '취소' : '선택';
  $('#picksum').textContent = picked.size ? `${picked.size}개 선택` : '지울 영상을 누르세요'; $('#pickdel').disabled = !picked.size;
  $('#listhint').textContent = picking ? '누르면 고르거나 뺄 수 있어요.' : '누르면 유튜브나 편집 화면이 열려요. 꾹 누르면 여러 개를 고를 수 있어요.';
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
    if (!e.target.closest('.more')) return; // the card itself is a link
    film1 = list.find(d => d.id === c.dataset.id); $('#h-menu').innerHTML = `<span class="no">${film1.id}</span>${esc(film1.name)}`;
    $('#menuedit').href = `editor.html?v=${film1.id}`; $('#menuup').textContent = linked() ? '유튜브에 다시 올리기' : '유튜브에 올리기'; return $('#menu').showModal();
  }
  const { id } = c.dataset; if (!picked.delete(id)) picked.add(id); mark();
});
for (const b of [$('#menu'), $('#upload')]) b.addEventListener('click', e => { if (e.target === b || e.target.closest('[data-close]')) b.close(); });
$('#menudel').addEventListener('click', () => { $('#menu').close(); pickMode(true, film1.id); $('#pickdel').click(); });
/* uploading: Claude does it in the signed-in browser and puts the link here */
const upSaid = $('#upload .said'), upGo = $('#upgo'); let shown = '비공개';
$('#menuup').addEventListener('click', () => {
  $('#menu').close(); shown = '비공개'; upSaid.textContent = ''; upGo.disabled = false;
  $('#h-upload').textContent = `${film1.id}번 유튜브에 ${linked() ? '다시 ' : ''}올리기`; $('#upwho').innerHTML = radios('upwho', ['비공개', '일부 공개', '공개'], shown);
  $('#upold').hidden = !linked(); $('#upload').showModal();
});
$('#upload').addEventListener('change', e => { shown = e.target.value; e.stopPropagation(); });
upGo.addEventListener('click', async () => {
  upGo.disabled = true; upSaid.textContent = '보내는 중이에요.'; const { id, name, trip } = film1, key = Date.now().toString(36);
  try { await relay.send(uploadPrompt({ id, name, trip }, shown, linked(), key), { id, key, text: `유튜브에 ${linked() ? '다시 ' : ''}올리기 (${shown})` }); $('#upload').close(); await drawList(); $('#listhint').textContent = `${id}번 업로드를 Claude에게 맡겼어요. 끝나면 유튜브 아이콘이 생겨요.`; }
  catch (e) { upSaid.textContent = e.message; upGo.disabled = false; }
});
$('#pick').addEventListener('click', () => pickMode(!picking));
addEventListener('keydown', e => { if (e.key === 'Escape' && picking && !document.querySelector('dialog[open]')) pickMode(false); });

const del = $('#del'), delGo = $('#delgo'); let sure = false;
function askDelete(second) { // asked twice
  const films = list.filter(d => picked.has(d.id)), what = films.length === 1 ? '이 영상을' : `영상 ${films.length}개를`; sure = second;
  $('#h-del').textContent = second ? `정말 ${what} 지울까요?` : `${what} 지울까요?`;
  $('#delbody').innerHTML = second ? '<p>마지막 확인이에요. 누르면 바로 목록에서 사라져요.</p>' : `<ul>${films.map(d => `<li><span class="no">${d.id}</span>${esc(d.name)}</li>`).join('')}</ul><p class="hint">완성 영상, 편집 내용, 수정 기록이 이 컴퓨터의 휴지통으로 가요. 원본 사진과 영상, 유튜브에 올린 영상은 그대로 있어요.</p>`;
  delGo.textContent = second ? '네, 지울게요' : '지우기'; del.querySelector('.said').textContent = '';
  delGo.disabled = second; if (second) setTimeout(() => { delGo.disabled = false; }, 700); // so a double tap does not answer both questions
}
$('#pickdel').addEventListener('click', () => { askDelete(false); del.showModal(); });
del.addEventListener('click', e => { if (e.target === del || e.target.closest('[data-close]')) del.close(); });
delGo.addEventListener('click', async () => {
  if (!sure) return askDelete(true);
  const ids = [...picked], said = del.querySelector('.said'); delGo.disabled = true; said.textContent = '지우는 중이에요.';
  try {
    const r = await fetch('api/projects/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }), d = await r.json(); if (!r.ok) throw new Error(d.error);
    list = list.filter(d => !ids.includes(d.id)); del.close(); pickMode(false); drawNew(); $('#listhint').textContent = `${ids.length}개를 지웠어요. 이 컴퓨터의 휴지통에 있어요.`;
  } catch (e) { said.textContent = e.message; delGo.disabled = false; drawList(); }
});
for (const e of ['pageshow', 'visibilitychange']) (e === 'pageshow' ? window : document).addEventListener(e, () => { if (list.length && mode === 'list' && !document.hidden) drawList(); });
async function like(id) { // from the editor: a new film in the manner of this one
  const film = list.find(d => d.id === id), t = film && index.find(t => t.name.slice(0, 4) === film.trip.slice(0, 4));
  if (!film) return;
  if (t) await select(t.slug);
  Object.assign(state, film.set, { plan: 'ours', part: film.part || 'all', ref: { id: film.id, name: film.name } });
  drawNew(); setMode('new');
}

/* ---------- 새로 만들기 ---------- */
let loadToken = 0;
const persist = () => { store('trip:' + current, JSON.stringify(state)); store('trip', current); store('newPath', newPath); };
const radios = (name, values, on) => `<div class="seg wrap" role="radiogroup">${values.map(x => { const [val, label] = Array.isArray(x) ? x : [x, x]; return `<label><input type="radio" name="${name}" value="${esc(val)}" ${val === on ? 'checked' : ''}><span>${esc(label)}</span></label>`; }).join('')}</div>`;
const splitBox = (s, pre = '', all = SPLITS) => radios(pre + 'episode', all, s.episode) + (s.episode === '나누기' || s.episode === '컨셉' ? radios(pre + 'parts', ['2편', '3편', '4편', '5편'], s.parts) : '')
  + (s.episode === '직접' ? `<textarea name="${pre}split" rows="3" maxlength="1000" aria-label="어떻게 나눌지" placeholder="예: 먹은 것만 모아 1편, 걸어 다닌 것 1편, 60초 하이라이트 1편">${esc(s.split)}</textarea>` : `<p class="hint">${SPLIT[s.episode](s)[0]}</p>`);
const NEXT = { auto: 'must', must: 'drop', drop: 'auto' }, PICK = { auto: '자동', must: '꼭 넣기', drop: '빼기' };

function drawNew() {
  if (state.ref && !list.some(d => d.id === state.ref.id)) state.ref = null; // that video was deleted
  const cover = t => list.findLast(d => d.trip.slice(0, 4) === t.name.slice(0, 4));
  $('#trips').innerHTML = index.map(t => { const c = cover(t); return `<label class="card"><input type="radio" name="trip" value="${esc(t.slug)}" ${t.slug === current ? 'checked' : ''}>${c ? `<img src="data/samples/${c.id}.jpg?v=${c.version}" alt="">` : '<i></i>'}<b>${esc(t.name)}</b><small>영상 ${t.videos}개${t.photos ? `, 사진 ${t.photos}장` : ''}</small></label>`; }).join('')
    + `<label class="card"><input type="radio" name="trip" value="${NEW}" ${current === NEW ? 'checked' : ''}><i>+</i><b>새 여행</b><small>사진·영상 올리기</small></label>`;
  $('#newbox').hidden = current !== NEW; drawUp();
  const parts = trip ? [...new Set(trip.items.map(r => r.part))] : [];
  $('#facts').innerHTML = parts.length > 1 ? `<p class="hint">두 번 이상 다녀온 폴더예요. 쓸 날짜를 골라 주세요.</p>` + radios('part', [['all', '모두'], ...parts.map(p => [String(p), dates(trip.items.filter(r => r.part === p))])], state.part) : '';
  $('#plans').innerHTML = PLANS.map(p => `<div class="plan"><label><input type="radio" name="plan" value="${p.id}" ${p.id === state.plan ? 'checked' : ''}><img src="data/plans/${p.id}.jpg" alt=""><b>${p.name.slice(3)}</b><span>${p.what}</span><small>${p.need === '추가 설치 없음' ? '바로 시작' : '필요: ' + p.need}</small></label><button type="button" data-plan="${p.id}" aria-label="${p.name.slice(3)} 예시와 설명">예시 보기</button></div>`).join('');
  $('#len').innerHTML = radios('length', OPTS[0][2], state.length);
  $('#split').innerHTML = splitBox(state);
  $('#opts').innerHTML = [...OPTS.slice(1), ...OPTS2].map(([k, label, vals]) => `<fieldset><legend>${label}</legend>${radios(k, vals, state[k])}</fieldset>`).join('')
    + `<div class="field" id="bgmbox" ${state.audio === '현장음 중심' ? 'hidden' : ''}><label for="bgm">음악 파일 경로</label><input id="bgm" type="text" value="${esc(state.bgm)}" placeholder="비워 두면 Claude가 먼저 물어봐요" spellcheck="false"></div>`;
  drawClips(); drawAsk();
}
function drawClips() {
  $('#clipsec').hidden = !trip;
  if (!trip) return;
  $('#clips').innerHTML = items().map(r => {
    const p = pick(r), n = notes[r.name]?.note || r.name, f = r.frames[Math.floor(r.frames.length / 2)];
    return `<button type="button" class="clip" data-name="${esc(r.name)}" data-pick="${p}" ${f ? '' : 'disabled'}>${f ? `<img loading="lazy" alt="" src="data/${encodeURIComponent(trip.slug)}/${f[0]}">` : '<i></i>'}<em>${PICK[p]}</em><b>${esc(n)}</b><small>${r.day}일차 ${r.time.slice(11, 16)}, ${r.kind === 'video' ? mmss(r.seconds) : '사진'}</small></button>`;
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
  state = { ...DEFAULTS, ...PLANS[0].set, ...saved, picks: { ...saved.picks } };
  drawNew();
}
$('#clips').addEventListener('click', e => {
  const b = e.target.closest('.clip');
  if (!b) return;
  const p = NEXT[b.dataset.pick];
  state.picks[b.dataset.name] = b.dataset.pick = p; b.querySelector('em').textContent = PICK[p]; drawAsk();
});
$('#reset').addEventListener('click', () => { for (const r of items()) delete state.picks[r.name]; drawClips(); drawAsk(); });

/* ---------- 스타일 예시 ---------- */
const about = $('#about'), film = about.querySelector('video');
$('#plans').addEventListener('click', e => {
  const p = PLANS.find(p => p.id === e.target.dataset.plan); if (!p) return;
  const { fit, flow, tip } = p.more, set = [['길이', p.set.length], ['컷 속도', p.set.pace], ['소리', p.set.audio], ['자막', p.set.caption], ['필요한 것', p.need === '추가 설치 없음' ? '없음, 바로 시작' : p.need]];
  $('#h-about').textContent = p.name.slice(3); film.poster = `data/plans/${p.id}.jpg`; film.src = `data/plans/${p.id}.mp4`;
  $('#aboutbody').innerHTML = `<p>${p.what}</p><p><b>이럴 때 좋아요</b> ${fit}</p><h3>이렇게 흘러가요</h3><ol>${flow.map(x => `<li>${x}</li>`).join('')}</ol><h3>기본 설정</h3><dl>${set.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl><p class="hint">${tip} 길이와 소리 같은 설정은 고른 뒤에 바꿀 수 있어요.</p>`;
  about.dataset.plan = p.id; about.showModal(); $('#aboutbody').parentElement.scrollTop = 0; film.play().catch(() => {});
});
about.addEventListener('close', () => { film.pause(); film.removeAttribute('src'); film.load(); });
about.addEventListener('click', e => { if (e.target === about || e.target.closest('[data-close]')) about.close(); });
$('#useplan').addEventListener('click', () => { about.close(); document.querySelector(`[name=plan][value=${about.dataset.plan}]`).click(); });

/* ---------- 사진·영상 올리기 ---------- */
let up = parse('upload'), sending = null, left = [], skipped = []; // up: { dir, n } the folder these go to; left: files that did not arrive
if (!up.dir) up = null;
const keepUp = () => store('upload', JSON.stringify(up || {}));
const post = async body => { const r = await fetch('api/uploads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json(); if (!r.ok) throw new Error(d.error); return d; };
const place = d => { up = { n: 0, ...up, dir: d.dir }; newPath = $('#newpath').value = d.path; $('#upname').value = d.dir; keepUp(); };
function forget() { up = null; left = []; skipped = []; newPath = $('#newpath').value = $('#upname').value = ''; keepUp(); drawUp(); drawAsk(); }
function drawUp() {
  $('#up').disabled = $('#upname').disabled = $('#newpath').disabled = !!sending;
  $('#up').lastChild.data = up && current === NEW ? '더 올리기' : '사진·영상 올리기';
  $('#uplist').innerHTML = sending ? `<p>${sending.at}/${sending.of} 올리는 중 <small>${esc(sending.name)}</small></p><progress max="1" value="${sending.done}" aria-label="올린 정도"></progress><p class="hint">끝날 때까지 이 화면을 켜 두세요.</p>`
    : (up ? `<p><b>${up.n}개</b> 올렸어요. <button type="button" class="text" data-up="forget">새로 시작</button></p>` : '')
      + (left.length ? `<p class="bad">${left.length}개를 못 올렸어요: ${esc(left.why)} <button type="button" class="text" data-up="again">다시 올리기</button></p>` : '')
      + (skipped.length ? `<p class="bad">쓸 수 없는 파일이라 뺐어요: ${esc(skipped.join(', '))}</p>` : '');
}
const putFile = (f, on) => new Promise((ok, no) => { // fetch cannot tell how much has been sent
  const x = new XMLHttpRequest(); x.open('PUT', `api/uploads/${encodeURIComponent(up.dir)}/${encodeURIComponent(f.name.replaceAll('/', ' '))}`);
  x.setRequestHeader('Content-Type', 'application/octet-stream'); x.setRequestHeader('X-Modified', f.lastModified);
  x.upload.onprogress = e => on(e.loaded);
  x.onload = () => { if (x.status === 200) return ok(); let why; try { why = JSON.parse(x.responseText).error; } catch { /* not from our server */ } no(Object.assign(new Error(why || `서버 오류 ${x.status}`), { status: x.status })); };
  x.onerror = () => no(new Error('연결이 끊겼어요')); x.send(f);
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
      try { await putFile(f, b => { sending.done = (sent + b) / all; const p = $('#uplist progress'); if (p) p.value = sending.done; }); up.n++; keepUp(); }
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
addEventListener('beforeunload', e => { if (sending) e.preventDefault(); });

/* ---------- 용량 ---------- */
const gb = b => b >= 1e9 ? (b / 1e9).toFixed(1) + 'GB' : Math.round(b / 1e6) + 'MB';
async function drawSize() {
  const s = await json('storage.json'), add = l => l.reduce((a, x) => a + x.bytes, 0), V = add(s.videos), O = add(s.trips);
  const rows = (l, head) => { const max = Math.max(...l.map(x => x.bytes)); return l.sort((a, b) => b.bytes - a.bytes).map(x => `<li>${head(x)}<span class="amt">${gb(x.bytes)}</span><i style="width:${x.bytes / max * 100}%"></i></li>`).join(''); };
  $('#sum').innerHTML = `<b>${gb(V)}</b> 영상 ${s.videos.length}개`;
  const parts = [['done', '완성 영상', V], ['work', '편집용 미리보기와 임시 컷', s.work], ['orig', '원본 여행 폴더', O], ['else', '그 밖에 쓰는 공간', Math.max(0, s.total - s.free - V - O - s.work)], ['free', '남은 공간', s.free]];
  $('#disk').innerHTML = parts.map(([k, , b]) => `<i class="${k}" style="flex-grow:${b / s.total}"></i>`).join('');
  $('#key').innerHTML = parts.map(([k, l, b]) => `<li><i class="${k}"></i>${l}<b>${gb(b)}</b></li>`).join('');
  $('#each').innerHTML = rows(s.videos, x => { const d = list.find(d => d.id === x.id); return `<a href="editor.html?v=${esc(x.id)}"><span class="no">${esc(x.id)}</span>${esc(d ? d.name : '목록에 없는 영상')}</a>`; });
  $('#orig').innerHTML = rows(s.trips, x => `<span>${esc(x.name)}</span>`);
}

/* ---------- 요청 보내기 ---------- */
function drawAsk() {
  const memo = $('#memo');
  if (mode !== 'new' || !current) return;
  if (memo.value !== state.memo) memo.value = state.memo || '';
  memo.style.height = 'auto'; memo.style.height = memo.scrollHeight + 'px';
  const c = counts(); let blocked = '';
  if (trip) $('#cliphint').textContent = `Claude가 ${c.auto.length + c.must.length}개 중에서 골라요.${c.must.length ? ` ${c.must.length}개는 꼭 넣어요.` : ''}${c.drop.length ? ` ${c.drop.length}개는 빼요.` : ''}`;
  if (current === NEW && sending) blocked = '올리는 중이에요. 다 올라가면 만들 수 있어요.';
  else if (current === NEW && !newPath.trim()) blocked = '사진이나 영상을 먼저 올려 주세요.';
  else if (trip && !c.must.length && !c.auto.length) blocked = '장면을 하나 이상 남겨 주세요.';
  else if (state.episode === '직접' && !state.split.trim()) blocked = '몇 편으로 어떻게 나눌지 적어 주세요.';
  persist();
  $('#marks').innerHTML = state.ref ? `<button type="button" data-unref="1" aria-label="${state.ref.id}번 느낌 빼기">${state.ref.id}번 느낌으로 ×</button>` : '';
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
  $('#h-sheet').textContent = ok ? '요청을 복사했어요' : '아래 내용을 복사해 주세요';
  $('#sheetsub').textContent = ok ? 'Claude에게 바로 보내거나, 대화창에 붙여 넣으세요.' : '자동 복사가 막혀 있어서 본문을 선택해 뒀어요.';
}
$('#ask').addEventListener('submit', e => {
  e.preventDefault();
  askKey = Date.now().toString(36); $('#prompt').textContent = buildPrompt(askKey);
  $('#relay').disabled = false; $('#sheet').showModal(); $('#prompt').scrollTop = 0; copy();
});
$('#setup').addEventListener('click', () => relay.settings());
$('#relay').addEventListener('click', async () => {
  $('#relay').disabled = true; $('#sheetsub').textContent = '보내는 중이에요.'; // stays off once sent, so a second tap cannot send it twice
  const isNew = current === NEW;
  try { await relay.send($('#prompt').textContent, { id: 'new', key: askKey, text: [trip?.name || newPath, state.memo.trim()].filter(Boolean).join(': ').slice(0, 4000) }); $('#h-sheet').textContent = 'Claude에게 보냈어요'; $('#sheetsub').textContent = '오른쪽 위 대기열에서 진행 상황을 볼 수 있어요.'; if (isNew) forget(); }
  catch (e) { $('#relay').disabled = false; $('#h-sheet').textContent = '보내지 못했어요'; $('#sheetsub').textContent = e.message; }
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
  $('#shelf').hidden = m !== 'list'; $('#new').hidden = m !== 'new'; $('#size').hidden = m !== 'size'; $('#find').hidden = m !== 'find'; $('#ask').hidden = m !== 'new';
  document.querySelectorAll('[name=mode]').forEach(r => { r.checked = r.value === m; });
  scrollTo(0, 0);
  if (m === 'list' && list.length) drawList();
  if (m === 'find') drawFind();
  if (m === 'size') drawSize().catch(e => { $('#sum').textContent = `용량을 읽지 못했어요: ${e.message}`; });
  drawAsk();
}
const fail = e => { $('#status').textContent = `자료를 읽지 못했어요: ${e.message}. 새로고침해 주세요.`; };
document.addEventListener('change', e => {
  const { name, value, type } = e.target;
  if (type !== 'radio') return;
  if (name === 'mode') return setMode(value);
  if (name === 'trip') return void select(value).catch(fail);
  state[name] = value;
  if (name === 'plan') { state.ref = null; Object.assign(state, planOf().set); drawNew(); document.querySelector(`[name=plan][value=${value}]`).focus(); return; }
  if (name === 'audio') $('#bgmbox').hidden = value === '현장음 중심';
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
