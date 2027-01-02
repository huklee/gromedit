"""The edit itself. projects/<id>.json is the only place a video's cut list is edited: the web editor and Claude both save here.

usage: .venv/bin/python -m gromedit.project show <id>      -> the whole timeline as text (read this instead of extracting anything again)
       .venv/bin/python -m gromedit.project render <id>    -> finished mp4; only cuts that changed are encoded
       .venv/bin/python -m gromedit.project done <id> <key> "<summary>"  -> tells the web editor that a request from it is finished
       .venv/bin/python -m gromedit.project done new|free|scan <key> "<summary>" [<id> ...]  -> the same for a new video or a request typed in the queue; <id> is the video that was made or changed
       .venv/bin/python -m gromedit.project youtube <id> <link>  -> what a tap in the list plays; without a link it plays the finished video here
       .venv/bin/python -m gromedit.project index          -> web/data/samples/index.json
From Python: p = load("24"); change p["clips"]; save(p, "what changed"). save() keeps the old revision in projects/history/.

A clip has the fields of gromedit/render.py with ids instead of paths: "src" (out/library.json files) and "bgm" (music key, "bgm_in" is where in the song to start, "bgm_fade_in" and "bgm_fade_out": true fade it over 2 seconds), plus a stable "id".
Times: in/out and subs are seconds in the SOURCE, narr and sfx are seconds from the START OF THE CUT in the finished video.
"""
import json, os, re, sys, time
from pathlib import Path
from .paths import ROOT

PROJECTS = Path(os.environ.get("TRIP_PROJECTS", ROOT / "projects"))  # tests point this at a copy
OUT, WORK = Path(os.environ.get("TRIP_OUT", ROOT / "web/data/samples")), ROOT / "out/samples"
LIB = ROOT / "out/library.json"
at = lambda s: f"{int(s // 60)}:{s % 60:04.1f}"


def write(path, data):
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1)); tmp.replace(path)


def load(id):
    return json.loads((PROJECTS / f"{id}.json").read_text())


def save(p, what, by="claude"):
    path = PROJECTS / f"{p['id']}.json"
    if path.exists():
        old = json.loads(path.read_text())
        if old["rev"] != p["rev"]:
            sys.exit(f"{p['id']} changed meanwhile (rev {old['rev']}, yours {p['rev']}): load it again")
        (PROJECTS / "history" / p["id"]).mkdir(parents=True, exist_ok=True)
        write(PROJECTS / "history" / p["id"] / f"{old['rev']:05}.json", old)
    used, n = {c.get("id") for c in p["clips"]}, 0
    for c in p["clips"]:
        while not c.get("id"):
            n += 1
            if f"n{p['rev']}-{n}" not in used:
                c["id"] = f"n{p['rev']}-{n}"
    p["rev"] += 1; p["saved"] = time.strftime("%Y-%m-%dT%H:%M:%S")
    p["log"] = [*p.get("log", []), {"rev": p["rev"], "at": p["saved"], "by": by, "what": what}][-200:]
    write(path, p)


def create(meta, cut):
    """First import of a cut list written by samples.py."""
    lib = json.loads(LIB.read_text()); file, music = ({v: k for k, v in lib[x].items()} for x in ("files", "music"))
    clips = []
    for n, c in enumerate(cut["clips"], 1):
        d = {"id": f"c{n}", "src": file[c["path"]], **{k: v for k, v in c.items() if k != "path" and v not in ("", [], None)}}
        if d.get("bgm"):
            d["bgm"] = music[d["bgm"]]
        clips.append(d)
    p = {**{k: meta[k] for k in ("id", "name", "trip", "point", "part", "set") if meta.get(k)}, "rev": 0, "settings": {k: v for k, v in cut.items() if k not in ("clips", "output", "title") and v}, "clips": clips}
    PROJECTS.mkdir(exist_ok=True)
    save(p, "First edit", "claude")
    return p


def resolve(p):
    """The same edit as gromedit/render.py reads it."""
    lib = json.loads(LIB.read_text())
    clips = []
    for c in p["clips"]:
        d = {k: v for k, v in c.items() if k not in ("id", "src")}
        clips.append({"path": lib["files"][c["src"]], **d, **({"bgm": lib["music"][c["bgm"]]} if c.get("bgm") else {})})
    return {**p["settings"], "clips": clips}


def show(p):
    lib = {i["id"]: i for i in json.loads((ROOT / "web/data/library.json").read_text())["items"]}
    from . import render
    done = OUT / f"{p['id']}.done.json"
    print(f"{p['id']}. {p['name']} ({p.get('trip', '')}) rev {p['rev']}, finished video has rev {json.loads(done.read_text())['rev'] if done.exists() else '-'}\n{p.get('point', '')}")
    t = 0
    for n, c in enumerate(p["clips"], 1):
        i, d = lib.get(c["src"], {}), render.length(p["settings"], c)
        said = [x[2] for x in c.get("subs", [])] + [x[2] for x in c.get("narr", [])] + [f"{k}={c[k]}" for k in ("title", "subtitle", "title_color", "note", "pop", "tag", "hud", "bgm", "bgm_in", "bgm_fade_in", "bgm_fade_out", "speed", "zoom") if c.get(k)]
        print(f"{n:3} {c['id']:6} {at(t)} {d:4.1f}s {i.get('name', c['src'])} {c['in']:g}-{c['out']:g} | {' / '.join(map(str, said))}")
        t += d
    print("Recent changes:", *[f"\n  rev {x['rev']} {x['at']} {x['by']}: {x['what']}" for x in p.get("log", [])[-15:]])


def done(id, key, summary, *made):
    if id not in ("new", "free", "scan"):  # these are not about a video that is there
        load(id)  # stops here if there is no such video
    for m in made:
        load(m)
    path = PROJECTS / "asks" / f"{id}.json"; path.parent.mkdir(parents=True, exist_ok=True)
    asks, now = json.loads(path.read_text()) if path.exists() else [], time.strftime("%Y-%m-%dT%H:%M:%S")
    ask = next((a for a in asks if a["key"] == key), None)
    if not ask:  # the request was copied by hand
        asks.append(ask := {"key": key, "at": now, "text": ""})
    ask.update(end=now, summary=summary.strip()[:400], seen=False, **({"made": made[0], "films": made} if made else {}))
    write(path, asks)


def youtube(id, link=""):
    m = re.search(r"(?:^|youtu\.be/|[?&]v=|/video/|/shorts/)([\w-]{11})(?![\w-])", link)
    if link and not m:
        sys.exit(f"no video id in {link}")
    p, film = load(id), OUT / f"{id}.done.json"; p.pop("youtube", None); p.pop("youtube_rev", None)  # not an edit: the revision stays
    # youtube_rev: the edit that is in the uploaded file, so the list can tell when the film has changed since
    write(PROJECTS / f"{id}.json", {**p, **({"youtube": m[1], "youtube_rev": json.loads(film.read_text())["rev"] if film.exists() else p["rev"]} if m else {})})


def finish(id):
    import subprocess
    from . import render
    p = load(id); cut = resolve(p)
    new, final = OUT / f"{id}.new.mp4", OUT / f"{id}.mp4"
    cut["output"] = str(new)
    try:
        render.make(cut)
        subprocess.run([render.FF, "-v", "error", "-y", "-ss", "1", "-i", str(new), "-frames:v", "1", "-vf", "scale=-2:540", str(OUT / f"{id}.jpg")], check=True)
        new.replace(final)
    finally:
        new.unlink(missing_ok=True)
    if OUT == ROOT / "web/data/samples":
        WORK.mkdir(parents=True, exist_ok=True)  # not there yet in a new installation
        write(WORK / f"{id}.json", {**cut, "output": str(final)})  # what tools/ compares the finished file with
    write(OUT / f"{id}.done.json", {"rev": p["rev"]})  # beside the video, so an export never fights with an edit being saved
    index()


def index():
    from . import bgm, render
    rows, names = [], bgm.tracks()
    for f in sorted(PROJECTS.glob("*.json")):
        p = json.loads(f.read_text()); v = OUT / f"{p['id']}.mp4"
        t, music = 0, {}
        for c in p["clips"]:
            if c.get("bgm"):
                music.setdefault(names[c["bgm"]], round(t))
            t += render.length(p["settings"], c)
        rows.append({**{k: p[k] for k in ("id", "name", "trip", "point", "part", "set") if k in p}, "seconds": round(t, 1), "cuts": len(p["clips"]), "music": [[a, n] for n, a in music.items()],
                     "version": int(v.stat().st_mtime) if v.exists() else 0})
    write(OUT / "index.json", rows)


if __name__ == "__main__":
    what, *ids = sys.argv[1:] or sys.exit(__doc__)
    if what == "show":
        show(load(ids[0]))
    elif what == "render":
        finish(ids[0])
    elif what == "done" and (len(ids) == 3 or len(ids) > 3 and ids[0] in ("new", "free")):
        done(*ids)
    elif what == "youtube" and len(ids) in (1, 2):
        youtube(*ids)
    elif what == "index":
        index()
    else:
        sys.exit(__doc__)
