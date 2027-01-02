// Sends a request straight into a Claude thread (server/index.mjs passes it on to the local relay). Shared by both pages.
const relay = (() => {
  const call = async (path, method, body) => {
    const r = await fetch('api/' + path, method ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}), d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || T('Server error {0}', r.status)), { status: r.status });
    return d;
  };
  document.body.insertAdjacentHTML('beforeend', `<dialog id="settings" aria-labelledby="h-settings"><form>
    <h2 id="h-settings">${T('Settings')}</h2>
    <div class="field"><label for="lang">${T('Language')}</label><select id="lang">${Object.entries(LANGS).map(([k, n]) => `<option value="${k}" lang="${k}" ${k === LANG ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="field"><label for="thread">${T('Claude thread ID')}</label><input id="thread" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="threadhint threadmsg"></div>
    <p class="hint" id="threadhint">${T('"Send to Claude" goes to this thread. You can also paste the whole link of the thread.')}</p>
    <p id="threadmsg" role="status"></p>
    <div class="acts"><button type="button" data-close>${T('Close')}</button><button class="main">${T('Save')}</button></div></form></dialog>`);
  const box = document.querySelector('#settings'), input = box.querySelector('input'), msg = box.querySelector('#threadmsg');
  async function settings(why = '') {
    msg.textContent = why; box.showModal();
    try { input.value = (await call('settings')).thread; } catch (e) { msg.textContent = e.message; }
  }
  box.addEventListener('click', e => { if (e.target === box || e.target.closest('[data-close]')) box.close(); });
  box.querySelector('#lang').addEventListener('change', e => { try { localStorage.setItem('lang', e.target.value); location.reload(); } catch (err) { msg.textContent = err.message; } });
  box.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault();
    try { input.value = (await call('settings', 'PUT', { thread: input.value })).thread; msg.textContent = input.value ? T('Saved.') : T('Left empty.'); } catch (err) { msg.textContent = err.message; }
  });

  /* ---------- everything Claude still has to do and did last, over all videos ---------- */
  document.body.insertAdjacentHTML('beforeend', `<dialog id="waiting" aria-labelledby="h-waiting"><h2 id="h-waiting">${T('AI queue')}</h2><p class="hint" role="status"></p><div class="rows"><ol></ol><h3></h3><div class="ended"></div></div><form><div class="box"><textarea rows="1" maxlength="4000" aria-label="${T('Ask AI for something now')}" placeholder="${T('Ask AI for anything')}"></textarea><button class="go">${T('Send')}</button></div><p class="hint said" role="status"></p></form><div class="acts"><button type="button" data-close>${T('Close')}</button></div></dialog>`);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const list = document.querySelector('#waiting'), button = document.querySelector('#queue');
  let items = [], ended = [], got = 0, timer = 0;
  const long = s => s < 3600 ? T('{0}m {1}s', Math.floor(s / 60), String(s % 60).padStart(2, '0')) : T('{0}h {1}m', Math.floor(s / 3600), Math.floor(s % 3600 / 60));
  const tick = () => { const more = Math.floor((performance.now() - got) / 1000); list.querySelectorAll('time').forEach((e, n) => { e.textContent = long(items[n].seconds + more); }); };
  function draw() {
    const n = items.filter(a => !a.late).length, on = items.some(a => a.working), wait = items.find(a => a.wait)?.wait, asks = wait && T(wait.for === 'approval' ? 'Waiting for your approval' : 'Waiting for your answer');
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3c.9 5.2 2.8 7.1 8 8-5.2.9-7.1 2.8-8 8-.9-5.2-2.8-7.1-8-8 5.2-.9 7.1-2.8 8-8z"/><path d="M19 15.5c.35 2 1 2.65 3 3-2 .35-2.65 1-3 3-.35-2-1-2.65-3-3 2-.35 2.65-1 3-3z"/></svg>${wait ? '<b class="asks">!</b>' : n ? `<b>${n}</b>` : ''}`; button.setAttribute('aria-label', T('AI queue, {0} left', n) + (wait ? `, ${asks}` : ''));
    list.querySelector('.hint').textContent = wait ? asks : items.length ? T(on ? '1 in progress, {0} waiting' : 'None in progress, {0} waiting', Math.max(0, n - 1)) : T('Nothing is waiting.');
    list.querySelector('ol').innerHTML = items.map(a => { const name = `${isNaN(a.id) ? '' : `<span class="no">${esc(a.id)}</span>`}${esc(isNaN(a.id) ? T(a.name) : a.name)}`; return `<li class="${a.wait ? 'asks' : a.working ? 'working' : ''}"><b>${isNaN(a.id) ? name : `<a href="editor.html?v=${esc(a.id)}">${name}</a>`}</b><p>${esc(a.text)}</p>${a.wait?.text ? `<p class="q">${esc(a.wait.text)}</p>` : ''}<small>${a.wait ? asks : a.late ? T('No word that it is done') : a.working ? `<span class="spin"></span>${T('In progress')}` : T('Waiting')} · <time></time></small>${a.wait ? `<a class="open" href="https://${location.hostname}:${esc(a.wait.port)}/#${esc(a.wait.thread)}" target="_blank" rel="noopener">${T('Open the thread to answer')}</a>` : ''}${a.late ? `<button type="button" data-id="${esc(a.id)}" data-key="${esc(a.key)}">${T('Remove from the queue')}</button>` : ''}</li>`; }).join('');
    list.querySelector('h3').textContent = ended.length ? T('Finished: {0}', ended.length) : '';
    const days = Map.groupBy(ended, a => a.end.slice(0, 10)), day = d => new Date(d + 'T00:00').toLocaleDateString(LANG, { year: d.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
    list.querySelector('.ended').innerHTML = [...days].map(([d, l]) => `<h4>${day(d)}</h4><ol>${l.map(a => `<li><a href="${isNaN(a.id) ? a.id === 'scan' ? './?find' : './' : `editor.html?v=${esc(a.id)}`}"><b>${isNaN(a.id) ? '' : `<span class="no">${esc(a.id)}</span>`}${esc(isNaN(a.id) ? T(a.name) : a.name)}</b><p>${esc(T(a.summary))}</p>${a.text ? `<small>${esc(T('Request: {0}', a.text))}</small>` : ''}<small>${T('done {0}', esc(a.end.slice(11, 16)))}${a.took === undefined ? '' : ` · ${T('took {0}', long(a.took))}`}</small></a></li>`).join('')}</ol>`).join('');
    tick();
  }
  async function history() { // all of it, so only while the list is open
    const l = await call('queue/done'); if (JSON.stringify(l) !== JSON.stringify(ended)) { ended = l; draw(); }
  }
  async function queue(next) {
    clearTimeout(timer);
    try { if (next || !document.hidden) { const l = next || await call('queue'), sum = o => JSON.stringify(o.map(a => [a.key, a.working, a.late, a.wait])), same = sum(l.open) === sum(items); items = l.open; got = performance.now(); if (!same || !button.firstChild) draw(); if (list.open) await history(); } } catch { /* the next round tries again */ }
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
    go.dataset.busy = '1'; fit(); said.textContent = T('Sending.');
    try {
      await send(freePrompt(text, v, key), { id: 'free', key, text });
      if (words.value.trim() === text) words.value = ''; said.textContent = T('Sent.');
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
