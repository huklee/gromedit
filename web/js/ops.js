// Edits on a cut list. Pure: each returns a new array and leaves the old one alone, so undo is just keeping the old arrays.
// Times: in/out and subs are seconds in the source, narr and sfx are seconds from the start of the finished cut (see gromedit/project.py).
export const FPS = 30, MIN = .2;
const even = x => { const f = Math.floor(x), d = x - f; return d > .5 || (d === .5 && f % 2) ? f + 1 : f; }; // rounds halves like Python, so preview and render agree on every length
const r3 = x => Math.round(x * 1000) / 1000;
const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const clean = c => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== '' && v != null && v !== false && !(Array.isArray(v) && !v.length)));
const each = (clips, i, f) => clips.map((c, n) => n === i ? clean(f(c)) : c);

export const len = c => Math.max(1, even((c.out - c.in) / (c.speed || 1) * FPS)) / FPS;
export const starts = clips => { let n = 0; return [0, ...clips.map(c => (n += Math.round(len(c) * FPS)) / FPS)]; }; // one more than clips: the last is the total
export const newId = () => 'w' + Math.random().toString(36).slice(2, 9);
export const set = (clips, i, patch) => each(clips, i, c => ({ ...c, ...patch }));

// off: where in the song it starts. Without bgm_in a song used again goes on where it stopped; gromedit/render.py does the same
export function music(clips) {
  const t = starts(clips), used = {}, parts = clips.flatMap((c, i) => c.bgm ? [{ i, key: c.bgm, a: t[i] }] : []);
  parts.forEach((p, n) => { p.end = parts[n + 1]?.i ?? clips.length; p.b = t[p.end]; p.off = clips[p.i].bgm_in ?? used[p.key] ?? 0; used[p.key] = p.off + p.b - p.a; });
  return parts;
}
// how loud a song is at t, 0-1, for the fades of its marker. The last song always fades out with the film. Same in gromedit/render.py
export function fade(clips, p, t) {
  const d = Math.min(2, (p.b - p.a) / 2), c = clips[p.i], up = c.bgm_fade_in ? (t - p.a) / d : 1, down = c.bgm_fade_out && p.end < clips.length ? (p.b - t) / d : 1;
  return Math.max(0, Math.min(1, up, down));
}

const MARK = ['bgm', 'bgm_in', 'bgm_fade_in', 'bgm_fade_out'], mark = c => clean(Object.fromEntries(MARK.map(k => [k, c[k]])));
export const unmark = c => without(c, ...MARK);
// a music marker means "from here on", so it stays at its place in the film when the cut carrying it leaves
export function remove(clips, i) {
  const rest = clips.filter((_, n) => n !== i);
  if (clips[i].bgm && rest[i] && !rest[i].bgm) rest[i] = { ...rest[i], ...mark(clips[i]) };
  return rest;
}
export function insert(clips, i, c) {
  const out = [...clips];
  if (i === 0 && out[0]?.bgm && !c.bgm) { c = { ...c, ...mark(out[0]) }; out[0] = unmark(out[0]); }
  out.splice(i, 0, clean(c));
  return out;
}
export const move = (clips, i, to) => i === to ? clips : insert(remove(clips, i), to, unmark(clips[i]));
export const duplicate = (clips, i) => insert(clips, i + 1, { ...unmark(clips[i]), id: newId() });

// still: the cut holds one picture (a photo or a frozen frame), so its second half must start from the same picture
export function split(clips, i, t, still) {
  const c = clips[i], s = c.speed || 1, d = len(c);
  t = Math.round(t * FPS) / FPS;
  if (t < 3 / FPS || d - t < 3 / FPS) return clips;
  const mid = r3(c.in + t * s), back = still ? t * s : 0;
  const left = { ...c, out: mid, subs: c.subs?.filter(x => x[0] < mid), narr: c.narr?.filter(x => x[0] < t).map(([a, b, x]) => [a, Math.min(b, t), x]), sfx: c.sfx?.filter(x => x[0] < t) };
  const right = { ...without(unmark(c), 'title', 'subtitle', 'title_color', 'pop'), id: newId(), in: still ? c.in : mid, out: still ? r3(c.out - back) : c.out,
    subs: c.subs?.filter(x => x[1] > mid).map(([a, b, ...x]) => [r3(a - back), r3(b - back), ...x]),
    narr: c.narr?.filter(x => x[1] > t).map(([a, b, x]) => [r3(Math.max(0, a - t)), r3(b - t), x]), sfx: c.sfx?.filter(x => x[0] >= t).map(([a, x]) => [r3(a - t), x]) };
  return [...clips.slice(0, i), clean(left), clean(right), ...clips.slice(i + 1)];
}
// max: seconds in the source; a sound past the new end would play over the next cut
const fit = c => { const d = len(c); return c.sfx ? { ...c, sfx: c.sfx.filter(x => x[0] < d) } : c; };
export const trim = (clips, i, side, sec, max) => each(clips, i, c => {
  const least = MIN * (c.speed || 1);
  if (side === 'out') return fit({ ...c, out: r3(Math.min(max, Math.max(c.in + least, sec))) });
  return fit({ ...c, in: r3(Math.max(0, Math.min(c.out - least, sec))) });
});
export const speed = (clips, i, v) => each(clips, i, c => {
  const k = (c.speed || 1) / v;
  return { ...c, speed: v === 1 ? undefined : v, narr: c.narr?.map(([a, b, x]) => [r3(a * k), r3(b * k), x]), sfx: c.sfx?.map(([a, x]) => [r3(a * k), x]) };
});
export const replace = (clips, i, src, from, to) => each(clips, i, c => ({ ...without(c, 'subs', 'rotate', 'stabilize', 'freeze', 'push', 'speed', 'gamma', 'zoom', 'zoom_y', 'focus'), src, in: r3(from), out: r3(to) }));
export const scaleMusic = (clips, a, b, k, base) => clips.map((c, n) => n >= a && n < b ? { ...c, music: Math.min(2, r3((c.music ?? base) * k)) } : c);
// a place name or a counter runs over many cuts: change the whole run
export function setRun(clips, i, key, v) {
  const old = clips[i][key] || ''; let a = i, b = i;
  while (a && (clips[a - 1][key] || '') === old) a--;
  while (b < clips.length - 1 && (clips[b + 1][key] || '') === old) b++;
  if (!old) a = b = i; // nothing there yet: only this cut
  return clips.map((c, n) => n >= a && n <= b ? clean({ ...c, [key]: v }) : c);
}

/* ---------- captions ---------- */
export const WHOLE = ['title', 'subtitle', 'caption', 'note', 'pop']; // one per cut, shown for the whole cut
export function texts(c) {
  const d = len(c), s = c.speed || 1, out = WHOLE.filter(k => c[k] !== undefined).map(kind => ({ kind, k: 0, a: 0, b: d, text: c[kind] }));
  c.subs?.forEach(([a, b, text, color], k) => { a = Math.max(0, (a - c.in) / s); b = Math.min(d, (b - c.in) / s); if (b > a) out.push({ kind: 'subs', k, a, b, text, color }); });
  c.narr?.forEach(([a, b, text], k) => { b = Math.min(d, b); if (b > a) out.push({ kind: 'narr', k, a, b, text }); });
  return out;
}
export const setText = (clips, i, kind, k, p) => clips.map((c, n) => { // keeps an empty text while it is being typed; dropEmpty() clears it
  if (n !== i) return c;
  if (WHOLE.includes(kind)) return { ...c, [kind]: p.text ?? c[kind] };
  const s = c.speed || 1, src = t => kind === 'subs' ? r3(c.in + t * s) : r3(t);
  return { ...c, [kind]: c[kind].map((x, m) => {
    if (m !== k) return x;
    const [a, b, text, color] = x, row = [p.a === undefined ? a : src(p.a), p.b === undefined ? b : src(p.b), p.text ?? text], hue = p.color ?? color;
    return kind === 'subs' && hue ? [...row, hue] : row;
  }) };
});
export function addText(clips, i, kind, text, a, b, color) { // -> [clips, k]
  if (WHOLE.includes(kind)) return [clips.map((c, n) => n === i ? { ...c, [kind]: text } : c), 0];
  const list = clips[i][kind] || [];
  return [setText(clips.map((c, n) => n === i ? { ...c, [kind]: [...list, [0, 0, text]] } : c), i, kind, list.length, { a, b, color }), list.length];
}
export const removeText = (clips, i, kind, k) => each(clips, i, c => WHOLE.includes(kind) ? without(c, kind, ...(kind === 'title' ? ['subtitle', 'title_color'] : [])) : { ...c, [kind]: c[kind].filter((_, m) => m !== k) });
export const dropEmpty = clips => {
  const bad = c => WHOLE.some(k => c[k] !== undefined && !c[k].trim()) || ['subs', 'narr'].some(k => c[k]?.some(x => !x[2].trim()));
  return clips.some(bad) ? clips.map(c => bad(c) ? clean({ ...c, ...Object.fromEntries(WHOLE.map(k => [k, c[k]?.trim()])), subs: c.subs?.filter(x => x[2].trim()), narr: c.narr?.filter(x => x[2].trim()) }) : c) : clips;
};
export const setSound = (clips, i, k, at, name) => each(clips, i, c => { const l = [...(c.sfx || [])]; if (name === null) l.splice(k, 1); else l[k ?? l.length] = [r3(at), name]; return { ...c, sfx: l }; });
