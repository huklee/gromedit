// The page in English or Korean. The code is written in English; ko.js has the Korean for every sentence.
// To add a language: a file like ko.js, a line in LANGS and WORDS, and its script tag in both pages. checks/i18n.test.mjs finds what is missing.
/* global KO */
const LANGS = { en: 'English', ko: '한국어' }, WORDS = { ko: typeof module === 'undefined' ? KO : require('./ko.js') };
const BACK = {}; for (const w of Object.values(WORDS)) for (const [e, x] of Object.entries(w)) BACK[x] ??= e;
const inEnglish = s => Object.hasOwn(BACK, s) ? BACK[s] : s; // settings and edit names saved before the page had two languages are in Korean
// {0}, {1}: what comes in; {s}: the English plural of the first one. A sentence nobody translated, or the user's own words, stays as it is
function tell(lang, s, ...a) {
  const e = inEnglish(s), t = Object.hasOwn(WORDS[lang] || {}, e) ? WORDS[lang][e] : e;
  return a.length ? t.replace(/\{(\d|s)\}/g, (_, k) => k === 's' ? (String(a[0]) === '1' ? '' : 's') : a[k]) : t;
}

let LANG = 'en';
if (typeof document !== 'undefined') {
  try { if (Object.hasOwn(LANGS, localStorage.getItem('lang'))) LANG = localStorage.getItem('lang'); } catch { /* private window */ }
  document.cookie = `lang=${LANG}; path=/; max-age=31536000; samesite=lax`; // the server answers in the same language
  document.documentElement.lang = LANG;
  if (LANG !== 'en') { // the words in the page itself, before anything is shown
    document.documentElement.style.visibility = 'hidden';
    document.addEventListener('readystatechange', () => { document.documentElement.style.visibility = ''; }, { once: true });
  }
}
const T = (s, ...a) => tell(LANG, s, ...a);
function translatePage() { // called once, while the page holds nothing but its own words
  if (LANG === 'en') return;
  const swap = s => s.replace(/\S(?:.*\S)?/s, x => T(x)), walk = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) if (!/^(SCRIPT|STYLE)$/.test(walk.currentNode.parentNode.nodeName)) walk.currentNode.data = swap(walk.currentNode.data);
  for (const a of ['aria-label', 'placeholder', 'content']) for (const e of document.querySelectorAll(`[${a}]`)) e.setAttribute(a, swap(e.getAttribute(a)));
}
if (typeof module !== 'undefined') module.exports = { LANGS, WORDS, tell };
