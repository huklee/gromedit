"""Which photos and videos of a trip in Google Photos to keep: a suggestion to look through on web/keep.html. It deletes nothing. How to choose: profile/keep-photos.md

usage: .venv/bin/python -m gromedit.keep prepare <trip>       -> small pictures and numbered sheets of every day, from what is on this Mac; lists what is missing
       .venv/bin/python -m gromedit.keep save <trip> <file>   -> checks the suggestion Claude made and shows it on the page
<trip> is the first day of a trip in projects/trips/<year>.json, for example 2019-08-11.
The file: {"YYYY-MM-DD": {"<number on the sheet>": "why it stays"}}. At most 10 photos and 3 videos a day; the user may keep more. Days that are not in the file stay as they are.
A picture from Google Photos goes to web/data/keep/<id>.jpg (a video also to <id>.mp4); run prepare again after that.
"""
import collections, json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps
from . import project, trips
from .paths import FF, ROOT

KEEP, PICS = trips.TRIPS / "keep", project.OUT.parent / "keep"
FILES = Path(os.environ.get("TRIP_FILES", ROOT / "out/trips"))
MOST = (10, 3)  # photos, videos


def items(trip):
    """[[id, time, is video]] of a trip; the place in it is the number on the sheets"""
    listing = trips.TRIPS / f"{trip[:4]}.items.json"
    found = json.loads(listing.read_text()).get(trip) if re.fullmatch(r"\d{4}-\d\d-\d\d", trip) and listing.exists() else None
    if not found:
        sys.exit(f"no list of photos for {trip}: look for the trips of that year first (profile/find-trips.md)")
    return found


def local(found):
    """{number: file} of what was already downloaded for a film. Its name is the time it was taken and its number then."""
    taken, second = collections.defaultdict(list), collections.Counter(at[:19] for _, at, _ in found)
    for f in sorted(FILES.glob("*/*"), key=lambda f: (len(f.parent.name), f)):  # the working copy before "<folder> ..." with the originals
        if m := re.fullmatch(r"(\d{8}_\d{6})_(\d{4})", f.stem):
            taken[m[1]].append((int(m[2]), f))
    res = {}
    for n, (_, at, video) in enumerate(found):
        same = [(k, f) for k, f in taken[re.sub("[-:]", "", at[:19]).replace("T", "_")] if (f.suffix.lower() in (".mp4", ".mov")) == bool(video)]
        hit = [f for k, f in same if second[at[:19]] == 1 or k == n]  # of two in one second only the number tells which
        if hit:
            res[n] = hit[0]
    return res


def shrink(file, path, size):
    im = Image.open(file); im.draft("RGB", (size, size)); im = ImageOps.exif_transpose(im).convert("RGB")
    part = path.with_name("." + path.name)  # the page shows a picture as soon as its file is there
    im.thumbnail((size, size)); im.save(part, quality=82); part.replace(path)


def prepare(trip):
    found, sheets = items(trip), PICS / "sheets" / trip
    have, films = local(found), {}
    if project.LIB.exists():
        films = {str(p): v for v, p in json.loads(project.LIB.read_text())["files"].items()}
    sheets.mkdir(parents=True, exist_ok=True)
    media, days = PICS.parent / "media", collections.defaultdict(list)

    def lost(there):  # server/keep.mjs reads it: a picture that is neither there nor in this list is still being made
        res = collections.defaultdict(list)
        for n, (gid, at, _) in enumerate(found):
            if not there(n, gid):
                res[at[:10]].append(gid)
        project.write(sheets / "missing.json", res)
        return res

    def make(n):
        gid, _, video = found[n]
        big, small, clip = PICS / f"{gid}.jpg", PICS / f"{gid}s.jpg", PICS / f"{gid}.mp4"
        try:
            if n in have and not big.exists():
                if video:
                    copy = next(media.glob(f"{films[str(have[n])]}-*.mp4"), None) if str(have[n]) in films else None
                    if copy and not clip.exists():
                        os.link(copy, clip)  # the 540p copy of the editor, not a second one
                    part = big.with_name("." + big.name)
                    subprocess.run([FF, "-y", "-v", "error", "-i", copy or have[n], "-vf", "thumbnail,scale=1280:1280:force_original_aspect_ratio=decrease", "-frames:v", "1", part], check=True)
                    part.replace(big)
                else:
                    shrink(have[n], big, 1280)
            if big.exists() and not small.exists():
                shrink(big, small, 420)
        except (OSError, subprocess.CalledProcessError) as e:  # one broken file does not stop the others
            print(f"{gid}: {e}", file=sys.stderr)

    lost(lambda n, gid: n in have or (PICS / f"{gid}.jpg").exists())
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(make, range(len(found))))
    missing = lost(lambda n, gid: (PICS / f"{gid}s.jpg").exists())
    for n, (gid, at, video) in enumerate(found):
        if gid not in missing[at[:10]]:
            days[at[:10]].append((n, gid, at, video))
    for old in sheets.glob("*.jpg"):
        old.unlink()
    for d, l in days.items():
        for s in range(0, len(l), 30):
            sheet = Image.new("RGB", (1590, 1420))
            for i, (n, gid, at, video) in enumerate(l[s:s + 30]):
                im, x, y = Image.open(PICS / f"{gid}s.jpg"), i % 6 * 265, i // 6 * 283
                im.thumbnail((262, 262)); sheet.paste(im, (x, y + 18)); ImageDraw.Draw(sheet).text((x + 2, y + 3), f"{n}  {at[11:19]}{'  VIDEO' if video else ''}", fill="yellow")
            sheet.save(sheets / f"{d}_{s // 30 + 1}.jpg", quality=85)
    for d in sorted({at[:10] for _, at, _ in found}):
        print(f"{d}: {len(days[d])} ready, {len(missing[d])} missing")
    print(f"sheets and missing.json: {sheets}")


def save(trip, picks):
    found, path = items(trip), KEEP / f"{trip}.json"
    old = json.loads(path.read_text()) if path.exists() else {"picks": {}, "keep": {}}
    for d, chosen in picks.items():
        mine = {n: x for n, x in enumerate(found) if x[1][:10] == d}
        chosen = {int(n): str(why).strip()[:120] for n, why in chosen.items()}
        if not mine or not set(chosen) <= set(mine):
            sys.exit(f"{d}: not a photo of that day: {sorted(set(chosen) - set(mine)) or 'no such day'}")
        if lost := [n for n, x in mine.items() if not (PICS / f"{x[0]}s.jpg").exists()]:
            sys.exit(f"{d}: nobody has seen {lost} yet. Get those pictures and run prepare first")
        for v, name in enumerate(("photos", "videos")):
            if sum(bool(mine[n][2]) == bool(v) for n in chosen) > MOST[v]:
                sys.exit(f"{d}: at most {MOST[v]} {name} a day")
        old["picks"][d] = {mine[n][0]: why for n, why in chosen.items()}
    KEEP.mkdir(parents=True, exist_ok=True); project.write(path, old)
    print(f"{trip}: {len(old['picks'])} of {len({x[1][:10] for x in found})} days have a suggestion -> {path}")


if __name__ == "__main__":
    match sys.argv[1:]:
        case ["prepare", t]: prepare(t)
        case ["save", t, f]: save(t, json.loads(Path(f).read_text()))
        case _: sys.exit(__doc__)
