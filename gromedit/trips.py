"""Trips found in Google Photos, one file per year: projects/trips/<year>.json. How to look for them: profile/find-trips.md

usage: .venv/bin/python -m gromedit.trips days <year>          -> days with many photos, joined into runs (from the local list of capture times, no network)
       .venv/bin/python -m gromedit.trips save <year> <file>   -> checks the list Claude made and shows it on the "Find trips" page
The file: [{"title", "place", "start": "YYYY-MM-DD", "end", "photos", "videos", "sure": true|false, "note", "films": ["20"], "cover": "/path/to/small.jpg", "photo": "AF1Qip...", "partner": ["AF1Qip..."]}]
title, place, start, end, sure and note are needed; photo is the id of the cover in Google Photos (the last part of its address), the card links to it. partner lists the photos that only the partner's shared tab has (counted in photos too).
from and to ("YYYY-MM-DDTHH:MM", optional) are the first and last minute of the trip and skip the ids inside them that are not of it (screenshots, work, home): with them photos and videos are counted here and what is left is listed in projects/trips/<year>.items.json as {trip: [[id, time, is video]]}. Trips the user took out stay out when a year is looked at again.
"""
import collections, datetime as dt, json, os, statistics, sys
from pathlib import Path
from . import project

LIBRARY = Path(os.environ.get("TRIP_LIBRARY", Path.home() / "Library/Application Support/gphotos-sidecar/library.json"))  # {"at", "items": [[id, time, is video]]}
TRIPS, COVERS = project.PROJECTS / "trips", project.OUT.parent / "trips"
day = dt.date.fromisoformat


def runs(year, items):
    """[(first day, last day, photos, videos, {day: count})]: busy days with at most one quiet day between them."""
    count, video = collections.Counter(), collections.Counter()
    for _, t, v in items:
        d = dt.datetime.fromisoformat(t).astimezone().date()
        if d.year == year or abs((d - dt.date(year, 7, 1)).days) < 200:  # a trip over New Year is seen whole
            count[d] += 1; video[d] += v
    usual = statistics.median([n for d, n in count.items() if d.year == year] or [0]); busy, out = max(12, usual * 2), []
    for d in sorted(d for d, n in count.items() if n >= busy):
        if out and (d - out[-1][-1]).days <= 2:
            out[-1].append(d)
        else:
            out.append([d])
    res = []
    for r in out:
        if r[0].year == year:  # a trip belongs to the year it began in
            all = [r[0] + dt.timedelta(n) for n in range((r[-1] - r[0]).days + 1)]
            res.append((r[0], r[-1], sum(count[d] - video[d] for d in all), sum(video[d] for d in all), {d: count[d] for d in all}))
    return usual, res


def days(year):
    if not LIBRARY.exists():
        sys.exit(f"no list of capture times: {LIBRARY}. Look through the year in Google Photos month by month instead.")
    lib = json.loads(LIBRARY.read_text()); usual, found = runs(year, lib["items"])
    print(f"{year}: list made {lib['at'][:10]} (later photos are not in it), usual day {usual:g} photos")
    for a, b, p, v, n in found:
        print(f"{a} ~ {b} ({(b - a).days + 1} days) photos {p} videos {v} | {' '.join(f'{d:%m/%d}({d:%a}):{c}' for d, c in n.items())}")


def save(year, rows):
    from PIL import Image, ImageOps
    path, listing, out = TRIPS / f"{year}.json", TRIPS / f"{year}.items.json", []
    items = json.loads(listing.read_text()) if listing.exists() else {}
    lib = sorted((dt.datetime.fromisoformat(t).astimezone().isoformat()[:19], i, v) for i, t, v in json.loads(LIBRARY.read_text())["items"]) if any(r.get("from") for r in rows) else []
    old = json.loads(path.read_text())["trips"] if path.exists() else []
    for r in rows:
        a, b = day(r["start"]), day(r["end"])
        if a.year != year or b < a or (b - a).days > 120:
            sys.exit(f"bad dates: {r['start']} ~ {r['end']}")
        t = {k: str(r[k]).strip()[:n] for k, n in (("title", 60), ("place", 80), ("note", 300))}
        if not t["title"]:
            sys.exit(f"no title: {r['start']}")
        t |= {"id": r["start"], "start": r["start"], "end": r["end"], "photos": int(r.get("photos", 0)), "videos": int(r.get("videos", 0)), "sure": r["sure"] is True, "films": [str(x) for x in r.get("films", [])]}
        if r.get("from"):
            f, l = (dt.datetime.fromisoformat(r[k]).isoformat()[:16] for k in ("from", "to"))
            if not (str(a) == f[:10] and str(b) == l[:10] and f <= l):
                sys.exit(f"from and to do not fit the days: {r['start']}")
            skip = set(r.get("skip", [])); mine = [[i, at, v] for at, i, v in lib if f <= at[:16] <= l and i not in skip]
            items[t["id"]] = mine
            t |= {"from": f, "to": l, "photos": sum(not x[2] for x in mine) + len(r.get("partner", [])), "videos": sum(x[2] for x in mine)}
        same = [o for o in old if o["start"] <= t["end"] and o["end"] >= t["start"]]
        t["photo"] = str(r.get("photo", ""))
        t["partner"] = [str(x) for x in r.get("partner", [])]
        t["out"] = any(o.get("out") for o in same)
        if r.get("cover"):
            COVERS.mkdir(parents=True, exist_ok=True)
            im = ImageOps.exif_transpose(Image.open(r["cover"])).convert("RGB"); im.thumbnail((640, 640)); im.save(COVERS / f"{r['start']}.jpg", quality=80)
        t["cover"] = (COVERS / f"{r['start']}.jpg").exists()
        out.append(t)
    if len({t["id"] for t in out}) < len(out):
        sys.exit("two trips start on the same day")
    TRIPS.mkdir(parents=True, exist_ok=True)
    if lib:
        project.write(listing, {t["id"]: items[t["id"]] for t in out if t["id"] in items})
    project.write(path, {"year": year, "at": dt.datetime.now().isoformat()[:19], "trips": sorted(out, key=lambda t: t["start"])})
    print(f"{year}: {len(out)} trips -> {path}")


if __name__ == "__main__":
    match sys.argv[1:]:
        case ["days", y]: days(int(y))
        case ["save", y, f]: save(int(y), json.loads(Path(f).read_text()))
        case _: sys.exit(__doc__)
