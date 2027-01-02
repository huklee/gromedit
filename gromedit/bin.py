"""Moves what the user confirmed on web/keep.html to the bin of Google Photos, in the user's signed-in browser (aside). Only the server starts it, after the user confirmed.

usage: .venv/bin/python -m gromedit.bin <trip>
It starts only when YouTube plays every film of the trip in 1080p, as long as the finished film here.
It reads projects/trips/keep/<trip>.bin.json {want: [ids], films: {number: YouTube id}, ...} and writes there how far it is. It never takes a photo that is not in want, never empties the bin,
and counts a photo as done only when the bin itself shows it. The first time it moves one photo and looks, before it goes on. A file <trip>.stop ends it before the next step.
"""
import collections, json, os, re, shutil, subprocess, sys, time
import imageio_ffmpeg
from . import project
from .keep import KEEP, items

ASIDE, SITE = os.environ.get("TRIP_ASIDE") or shutil.which("aside") or os.path.expanduser("~/.local/bin/aside"), os.environ.get("TRIP_GOOGLE", "https://photos.google.com")
MOST = 80  # at once. Each step is one search, and about 60 searches in a row once made every search empty

# One step in the browser. ARG: {op: 'bin' | 'move' | 'film', site, day, ids}. A step may take 120 s.
SCRIPT = r"""
const until = Date.now() + 90000, want = new Set(ARG.ids), out = o => console.log('RESULT ' + JSON.stringify(o));
const t = globalThis.binTab || (globalThis.binTab = await openTab('about:blank')), js = (f, ...a) => t.evaluate(`(${f})(${a.map(x => JSON.stringify(x)).join()})`);
const [y, m, d] = (ARG.day || '').split('-').map(Number), kind = ARG.op === 'bin' ? 'trash' : 'photo';
await t.setViewportSize({ width: 1300, height: 900 });
if (ARG.op === 'film') { // a private film plays too, the browser is signed in
  const films = {};
  for (const id of ARG.ids) { await t.goto('https://www.youtube.com/watch?v=' + id, { waitUntil: 'domcontentloaded' }); await sleep(1500); films[id] = await js(() => { const r = window.ytInitialPlayerResponse || {}; return { ok: r.playabilityStatus?.status === 'OK', id: r.videoDetails?.videoId, seconds: +r.videoDetails?.lengthSeconds || 0, height: Math.max(0, ...(r.streamingData?.adaptiveFormats || []).map(f => f.height || 0)) }; }); }
  return out({ films });
}
await t.goto(ARG.op === 'bin' ? ARG.site + '/trash' : ARG.site + '/search/' + encodeURIComponent(`${y}년 ${m}월 ${d}일`), { waitUntil: 'domcontentloaded' }); await sleep(ARG.wait);
const seen = kind => [...document.querySelectorAll('[role=checkbox]')].map(c => c.parentElement.querySelector(`:scope > a[href*="${kind}/"]`)?.href.split(kind + '/').pop().split(/[?/]/)[0]).filter(Boolean);
const down = kind => { const l = [...document.querySelectorAll(`a[href*="${kind}/"]`)].filter(a => a.parentElement.querySelector('[role=checkbox]')); l.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top); l.at(-1)?.scrollIntoView({ block: 'start' }); };
const boxes = ids => { // clicks the boxes of ids that are on the screen, or without ids answers which are checked. Each is looked up again: a click may draw the page anew
  const of = c => c.parentElement.querySelector(':scope > a[href*="photo/"]')?.href.split('photo/').pop().split(/[?/]/)[0], all = () => [...document.querySelectorAll('[role=checkbox]')].filter(of); // without the box that takes a whole day
  if (!ids) return all().filter(c => c.getAttribute('aria-checked') === 'true').map(of);
  for (const x of ids) { const c = all().find(c => of(c) === x); if (c && c.getAttribute('aria-checked') !== 'true') c.click(); }
};
const look = () => { // the number of selected photos and the button that moves them
  const on = e => e.getBoundingClientRect().width > 0, n = [...document.querySelectorAll('div, span')].filter(e => !e.children.length && on(e)).map(e => /^([\d,.]+) selected$|^([\d,.]+)\s*개.*선택/.exec(e.textContent.trim())).filter(Boolean).map(m => +(m[1] || m[2]).replace(/\D/g, ''));
  return { n: n[0] ?? 0, buttons: [...document.querySelectorAll('button[aria-label]')].filter(b => on(b) && /^(Move to (bin|trash)|휴지통으로 이동)$/i.test(b.getAttribute('aria-label'))).length };
};
const press = where => { // where: 'bar' or 'dialog'. Only the one button that says it moves to the bin
  const on = e => e.getBoundingClientRect().width > 0, name = b => (b.getAttribute('aria-label') || b.textContent).trim(), box = [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].filter(on);
  const l = where === 'bar' ? [...document.querySelectorAll('button[aria-label]')].filter(b => !b.closest('[role=dialog], [role=alertdialog]')) : box.flatMap(b => [...b.querySelectorAll('button')]);
  const hit = l.filter(b => on(b) && /^(Move to (bin|trash)|휴지통으로 이동)$/i.test(name(b)) && !b.disabled);
  if (hit.length === 1) hit[0].click(); return { ok: hit.length === 1, text: box.map(b => b.innerText).join(' | ').slice(0, 400) };
};
const giveUp = async (error, detail) => { await t.keyboard.press('Escape'); await sleep(400); await t.keyboard.press('Escape'); out({ error, detail }); };
if (!(await js(() => location.href)).startsWith(ARG.site)) return out({ error: 'login' });
const found = new Set(), all = new Set(); let still = 0;
while (Date.now() < until && still < 5 && [...want].some(x => !found.has(x))) {
  const n = all.size; for (const x of await js(seen, kind)) all.add(x);
  if (ARG.op === 'move') { await js(boxes, ARG.ids.filter(x => !found.has(x))); await sleep(300); for (const x of await js(boxes)) { if (!want.has(x)) return giveUp('other', x); found.add(x); } } else for (const x of all) if (want.has(x)) found.add(x);
  still = all.size === n ? still + 1 : 0; await js(down, kind); await sleep(700);
}
if (ARG.op === 'bin') return out({ found: [...found], seen: all.size, whole: still >= 5 });
if (!all.size) return out({ error: 'search' });
if (!found.size) return out({ found: [] });
const bar = await js(look); if (bar.n !== found.size || bar.buttons !== 1) return giveUp('count', { ...bar, picked: found.size });
if (!(await js(press, 'bar')).ok) return giveUp('dialog', 'no button');
let last; for (let i = 0; i < 20; i++) { await sleep(400); last = await js(press, 'dialog'); if (last.ok) break; }
if (!last.ok) return giveUp('dialog', last.text);
for (let i = 0; i < 40 && (await js(look)).n; i++) await sleep(500);
out({ found: [...found], text: last.text });
"""


class Halt(Exception):
    """str: why it ends, a word that web/js/keep.js explains"""


class Browser:
    id = "new"

    def step(self, op, ids, day=""):
        arg = {"op": op, "site": SITE, "ids": ids, "day": day, "wait": int(os.environ.get("TRIP_WAIT", 5000))}
        code = f"const ARG = {json.dumps(arg)};\nawait (async () => {{{SCRIPT}}})();"
        try:
            r = subprocess.run([ASIDE, "repl", "--session", self.id, "--json", "--agent", "claude-code", "--title", "gromedit: photos to the bin", "--file", "-"], input=code, capture_output=True, text=True, timeout=180)
            d = json.loads(r.stdout); self.id = d.get("sessionId", self.id)
            text = "\n".join(c.get("text", "") for c in d["run"]["content"])
        except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired) as e:
            raise Halt("aside") from e
        if not (m := re.findall(r"^(?:> )?RESULT (\{.*\})$", text, re.M)):
            print(text[-1500:], file=sys.stderr); raise Halt("aside")
        return json.loads(m[-1])

    def close(self):
        if self.id != "new":
            subprocess.run([ASIDE, "repl", "--session", self.id, "--close"], capture_output=True, timeout=30)


def clear(trip):
    path, stop, web = KEEP / f"{trip}.bin.json", KEEP / f"{trip}.stop", Browser()
    d = json.loads(path.read_text()); d.update(state="run", pid=os.getpid(), error="", left=[]); project.write(path, d)
    day = {x[0]: x[1][:10] for x in items(trip)}

    def binned(ids):  # which of them the bin shows
        got = web.step("bin", ids)
        if got.get("error"):
            raise Halt(got["error"])
        new = [g for g in got["found"] if g in ids]
        d["done"].update({g: time.strftime("%Y-%m-%dT%H:%M:%S") for g in new}); project.write(path, d)
        return set(new)

    def on_youtube():
        got = web.step("film", list(d["films"].values())).get("films", {})
        for n, v in d["films"].items():
            x, mine = got.get(v) or {}, project.OUT / f"{n}.mp4"
            long = next(imageio_ffmpeg.read_frames(mine))["duration"] if mine.exists() else x.get("seconds")
            if not x.get("ok") or x.get("id") != v or x.get("height", 0) < 1080 or abs(x["seconds"] - long) > 2:
                print(n, v, x, long, file=sys.stderr); return False
        return bool(d["films"])

    try:
        if not on_youtube():
            raise Halt("youtube")
        todo = [g for g in d["want"] if g not in d["done"] and g in day]
        if todo:
            binned(todo)  # an earlier run may have ended between moving and looking
        days, sure = collections.defaultdict(list), False
        for g in todo:
            if g not in d["done"]:
                days[day[g]].append(g)
        for name, ids in sorted(days.items()):
            while ids:
                if stop.exists():
                    raise Halt("stop")
                now = ids[:MOST] if sure else ids[:1]
                ids = ids[len(now):]
                got = web.step("move", now, name)
                if got.get("detail"):
                    print(got, file=sys.stderr)
                there = binned(now) if got.get("error") or got.get("found") else set()
                if got.get("found") and not there >= set(got["found"]):
                    time.sleep(3); there |= binned(now)  # the bin can be a moment late
                if got.get("error"):
                    raise Halt(got["error"])
                if not there >= set(got["found"]):
                    raise Halt("bin")
                sure = sure or bool(there)
                d["left"] += [g for g in now if g not in there]; project.write(path, d)
        d["state"] = "done"
    except Halt as e:
        d.update(state="stop" if str(e) == "stop" else "fail", error=str(e))
    finally:
        if d["state"] == "run":
            d.update(state="fail", error="aside")
        stop.unlink(missing_ok=True); project.write(path, d); web.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    clear(sys.argv[1])
