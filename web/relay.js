// Sends a request straight into a Claude thread (serve.mjs passes it on to the local relay). Shared by both pages.
const relay = (() => {
  const call = async (path, method, body) => {
    const r = await fetch('api/' + path, method ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}), d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || `서버 오류 ${r.status}`), { status: r.status });
    return d;
  };
  document.body.insertAdjacentHTML('beforeend', `<dialog id="settings" aria-labelledby="h-settings"><form>
    <h2 id="h-settings">설정</h2>
    <div class="field"><label for="thread">Claude 스레드 아이디</label><input id="thread" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="threadhint threadmsg"></div>
    <p class="hint" id="threadhint">'Claude에게 보내기'를 누르면 이 스레드로 가요. 스레드 링크를 통째로 붙여 넣어도 돼요.</p>
    <p id="threadmsg" role="status"></p>
    <div class="acts"><button type="button" data-close>닫기</button><button class="main">저장</button></div></form></dialog>`);
  const box = document.querySelector('#settings'), input = box.querySelector('input'), msg = box.querySelector('#threadmsg');
  async function settings(why = '') {
    msg.textContent = why; box.showModal();
    try { input.value = (await call('settings')).thread; } catch (e) { msg.textContent = e.message; }
  }
  box.addEventListener('click', e => { if (e.target === box || e.target.closest('[data-close]')) box.close(); });
  box.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault();
    try { input.value = (await call('settings', 'PUT', { thread: input.value })).thread; msg.textContent = input.value ? '저장했어요.' : '비워 뒀어요.'; } catch (err) { msg.textContent = err.message; }
  });

  /* ---------- everything Claude still has to do and did last, over all videos ---------- */
  document.body.insertAdjacentHTML('beforeend', '<dialog id="waiting" aria-labelledby="h-waiting"><h2 id="h-waiting">AI 대기열</h2><p class="hint" role="status"></p><div class="rows"><ol></ol><h3></h3><div class="ended"></div></div><form><div class="box"><textarea rows="1" maxlength="4000" aria-label="AI에게 바로 부탁하기" placeholder="AI에게 무엇이든 부탁하세요"></textarea><button class="go">보내기</button></div><p class="hint said" role="status"></p></form><div class="acts"><button type="button" data-close>닫기</button></div></dialog>');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const list = document.querySelector('#waiting'), button = document.querySelector('#queue');
  let items = [], ended = [], got = 0, timer = 0;
  const long = s => s < 3600 ? `${Math.floor(s / 60)}분 ${String(s % 60).padStart(2, '0')}초` : `${Math.floor(s / 3600)}시간 ${Math.floor(s % 3600 / 60)}분`;
  const tick = () => { const more = Math.floor((performance.now() - got) / 1000); list.querySelectorAll('time').forEach((e, n) => { e.textContent = long(items[n].seconds + more); }); };
  function draw() {
    const n = items.filter(a => !a.late).length, on = items.some(a => a.working);
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3c.9 5.2 2.8 7.1 8 8-5.2.9-7.1 2.8-8 8-.9-5.2-2.8-7.1-8-8 5.2-.9 7.1-2.8 8-8z"/><path d="M19 15.5c.35 2 1 2.65 3 3-2 .35-2.65 1-3 3-.35-2-1-2.65-3-3 2-.35 2.65-1 3-3z"/></svg>${n ? `<b>${n}</b>` : ''}`; button.setAttribute('aria-label', `AI 대기열, ${n}개 남음`);
    list.querySelector('.hint').textContent = items.length ? `${on ? '1개 작업 중' : '작업 중인 것 없음'}, ${Math.max(0, n - 1)}개 대기` : '밀린 부탁이 없어요.';
    list.querySelector('ol').innerHTML = items.map(a => { const name = `${isNaN(a.id) ? '' : `<span class="no">${esc(a.id)}</span>`}${esc(a.name)}`; return `<li class="${a.working ? 'working' : ''}"><b>${isNaN(a.id) ? name : `<a href="editor.html?v=${esc(a.id)}">${name}</a>`}</b><p>${esc(a.text)}</p><small>${a.late ? '완료 알림이 없어요 · ' : a.working ? '<span class="spin"></span>작업 중 · ' : '대기 중 · '}<time></time></small>${a.late ? `<button type="button" data-id="${esc(a.id)}" data-key="${esc(a.key)}">대기열에서 지우기</button>` : ''}</li>`; }).join('');
    list.querySelector('h3').textContent = ended.length ? `완료 ${ended.length}개` : '';
    const days = Map.groupBy(ended, a => a.end.slice(0, 10)), day = d => new Date(d + 'T00:00').toLocaleDateString('ko', { year: d.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
    list.querySelector('.ended').innerHTML = [...days].map(([d, l]) => `<h4>${day(d)}</h4><ol>${l.map(a => `<li><a href="${isNaN(a.id) ? a.id === 'scan' ? './?find' : './' : `editor.html?v=${esc(a.id)}`}"><b>${isNaN(a.id) ? '' : `<span class="no">${esc(a.id)}</span>`}${esc(a.name)}</b><p>${esc(a.summary)}</p>${a.text ? `<small>부탁: ${esc(a.text)}</small>` : ''}<small>${esc(a.end.slice(11, 16))} 완료${a.took === undefined ? '' : ` · ${long(a.took)} 걸림`}</small></a></li>`).join('')}</ol>`).join('');
    tick();
  }
  async function history() { // all of it, so only while the list is open
    const l = await call('queue/done'); if (JSON.stringify(l) !== JSON.stringify(ended)) { ended = l; draw(); }
  }
  async function queue(next) {
    clearTimeout(timer);
    try { if (next || !document.hidden) { const l = next || await call('queue'), sum = o => JSON.stringify(o.map(a => [a.key, a.working, a.late])), same = sum(l.open) === sum(items); items = l.open; got = performance.now(); if (!same || !button.firstChild) draw(); if (list.open) await history(); } } catch { /* the next round tries again */ }
    clearTimeout(timer); timer = setTimeout(queue, 8000);
  }
  setInterval(() => { if (list.open) tick(); }, 1000);
  const say = list.querySelector('form'), words = say.querySelector('textarea'), go = say.querySelector('button'), said = say.querySelector('.said'), mouse = matchMedia('(hover: hover) and (pointer: fine)');
  const fit = () => { words.style.height = 'auto'; words.style.height = words.scrollHeight + 'px'; go.disabled = !words.value.trim() || go.dataset.busy === '1'; };
  button.addEventListener('click', () => { draw(); said.textContent = ''; list.showModal(); fit(); if (mouse.matches) words.focus(); else document.activeElement.blur(); queue(); }); // no keyboard over the list on a phone
  words.addEventListener('input', fit);
  words.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && mouse.matches) { e.preventDefault(); if (!go.disabled) say.requestSubmit(); } });
  say.addEventListener('submit', async e => {
    e.preventDefault(); const text = words.value.trim(); if (!text || go.dataset.busy === '1') return;
    const key = Date.now().toString(36), v = location.pathname.endsWith('editor.html') && new URLSearchParams(location.search).get('v');
    go.dataset.busy = '1'; fit(); said.textContent = '보내는 중이에요.';
    try {
      await send(`${text}\n\n---\n(여행 편집실의 AI 대기열에서 보낸 부탁)\n- 작업 폴더: ${HOME}. 영상을 고치거나 만들 때는 CLAUDE.md와 profile/vlog.md를 따른다.${v ? `\n- 지금 열어 둔 영상: ${v}번 (project.py show ${v}). 다른 영상을 말하지 않았으면 이 영상 이야기다.` : ''}\n- 모두 끝나면 마지막에 꼭 작업 폴더에서 .venv/bin/python project.py done free ${key} "<한 일이나 답을 한두 문장으로>" <고친 영상 번호> 를 실행한다. 고친 영상이 없으면 번호는 뺀다. 되물을 것이 있을 때도 그 내용을 적어 실행한다.`, { id: 'free', key, text });
      if (words.value.trim() === text) words.value = ''; said.textContent = '보냈어요.';
    } catch (err) { said.textContent = err.message; }
    go.dataset.busy = ''; fit();
  });
  list.addEventListener('click', async e => {
    const b = e.target.closest('button'), to = e.target.closest('a');
    if (to && !e.metaKey && !e.ctrlKey && to.href === location.href) { e.preventDefault(); return list.close(); } // this video is already open
    if (e.target === list || b?.dataset.close !== undefined) return list.close();
    if (b?.dataset.key) try { queue(await call('queue', 'POST', { id: b.dataset.id, key: b.dataset.key })); } catch (err) { list.querySelector('.hint').textContent = err.message; }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) queue(); });
  queue();
  async function send(text, ask) { // ask: { id, key, text } of the video, to show when it is finished
    try { const r = await call('relay', 'POST', { text, ask }); queue(); return r; } catch (e) { if (e.status === 428) settings(e.message); throw e; }
  }
  return { settings, send };
})();
