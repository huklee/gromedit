// Small helpers of the editor and its player.
export const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const store = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); return true; } catch { return false; } };
export const recall = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
export const clamp = (a, x, b) => Math.max(a, Math.min(b, x)), clock = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
