"""Photos of the places on a map card, and the short cards that zoom from place to place and open them in a speech bubble (gromedit/mapcard.py).
Usage: .venv/bin/python -m gromedit.spots find "<place, words>"                      free photos from Wikimedia Commons; only these words are sent. Look at out/maps/photos/find.jpg
       .venv/bin/python -m gromedit.spots take <film> <key> <number in find.jpg>     saves it as out/maps/photos/<film>-<key>.jpg, with its credit in <film>.json
       .venv/bin/python -m gromedit.spots take <film> <key> <path of our own photo>  the same without a credit
The guide is .claude/skills/spot-photos/SKILL.md."""
import html, io, json, math, re, sys, time, urllib.error, urllib.parse, urllib.request
from PIL import Image, ImageDraw, ImageFont, ImageOps
from .paths import ROOT

DIR = ROOT / "out/maps/photos"
FREE = re.compile(r"(CC0|Public domain|CC BY \d(\.\d)?)( [a-z]{2,3})?", re.I)  # no SA, NC or ND: the film would have to follow them


def get(url):
    """Commons is often busy: one request at a time, and wait when it asks for it."""
    for n in range(6):
        time.sleep(5 * n or .5)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "spots/1"}), timeout=60) as r:
                data = r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500:
                raise
            wait = e.headers.get("Retry-After") or ""
            time.sleep(min(60, int(wait)) if wait.isdigit() else 0)
            continue
        if not data.startswith(b'{"error"'):  # "too busy" comes as a normal answer
            return data
    sys.exit("Wikimedia Commons is too busy. Try again in a few minutes.")


def usable(page):
    """(artist, licence, page, thumbnail) of a search result, or None if the licence, size or shape does not fit."""
    i = (page.get("imageinfo") or [{}])[0]; meta = i.get("extmetadata", {})
    text = lambda k: " ".join(html.unescape(re.sub(r"<[^>]*>", "", meta.get(k, {}).get("value", ""))).split())
    by, licence = text("Artist"), text("LicenseShortName")
    if FREE.fullmatch(licence) and 0 < len(by) <= 30 and i.get("width", 0) >= 1500 and 1.2 <= i["width"] / i["height"] <= 1.9:  # a longer name does not fit in the bubble
        return by, licence, i["descriptionurl"], i["thumburl"]


def find(words):
    found = {}
    for kind in "attribution", "unrestricted":
        q = dict(action="query", format="json", generator="search", gsrnamespace=6, gsrlimit=20, gsrsearch=f"{words} filetype:bitmap haslicense:{kind}",
                 prop="imageinfo", iiprop="url|size|extmetadata", iiextmetadatafilter="Artist|LicenseShortName", iiurlwidth=330)
        pages = json.loads(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(q))).get("query", {}).get("pages", {})
        found |= {u[2]: u for p in sorted(pages.values(), key=lambda p: p["index"]) if (u := usable(p))}
    found = list(found.values())[:12]
    if not found:
        sys.exit("No free photo found. Try other words, such as the name in English.")
    sheet = Image.new("RGB", (5 * 340, -(-len(found) // 5) * 260), "white"); d = ImageDraw.Draw(sheet); font = ImageFont.load_default(28)
    for n, (by, licence, page, thumb) in enumerate(found):
        x, y = n % 5 * 340, n // 5 * 260
        sheet.paste(ImageOps.contain(Image.open(io.BytesIO(get(thumb))).convert("RGB"), (330, 250)), (x, y))
        d.rectangle((x, y, x + 44, y + 36), fill="black"); d.text((x + 6, y + 2), str(n + 1), font=font, fill="white")
        print(n + 1, by, licence, urllib.parse.unquote(page), sep=" | ")
    DIR.mkdir(parents=True, exist_ok=True)
    sheet.save(DIR / "find.jpg"); (DIR / "find.json").write_text(json.dumps(found, ensure_ascii=False))
    print(DIR / "find.jpg")


def take(film, key, what):
    path, book = DIR / f"{film}-{key}.jpg", DIR / f"{film}.json"
    credit = json.loads(book.read_text()) if book.exists() else {}
    if what.isdigit():
        *credit[key], thumb = json.loads((DIR / "find.json").read_text())[int(what) - 1]
        what = io.BytesIO(get(thumb.replace("/330px-", "/1280px-")))
    else:
        credit.pop(key, None)
    im = ImageOps.exif_transpose(Image.open(what)).convert("RGB")
    DIR.mkdir(parents=True, exist_ok=True)
    ImageOps.fit(im, (1440, 960), Image.Resampling.LANCZOS).save(path, quality=92)  # the pixels only: no GPS
    book.write_text(json.dumps(credit, ensure_ascii=False, indent=1))
    return path


def zooms(film, place, stops, more={}, secs={}):
    """Cards for CARDS in cards.py, one per change of place: from a view that holds the last place and the new one, in to the new one, where its photo opens.
    stops: [(name, lat, lon, start view)]; a start view (lat, lon, width in metres) begins a new day, None goes on from the last place.
    more: {number of the stop: [(key of a photo, second it takes over)]}, if not just the photo with that number; [] for no photo. secs: {number of the stop: length}"""
    book = DIR / f"{film}.json"
    credit = json.loads(book.read_text()) if book.exists() else {}
    line = lambda k: f"사진: {credit[k][0]}, {credit[k][1]}, Wikimedia Commons" if k in credit else ""
    out = []
    for n, (name, la, lo, start) in enumerate(stops, 1):
        east = 111320 * math.cos(math.radians(la))  # metres in a degree of longitude
        if start:
            pins, view = [], start
        else:
            old, a, o, _ = stops[n - 2]
            dx, dy = (lo - o) * east, (la - a) * 110950
            side = ("l" if dx > 0 else "r") if abs(dx) > abs(dy) else "b" if dy > 0 else "t"  # the old name goes on the far side
            pins, view = [(0, old, a, o, side, n - 1)], ((la + a) / 2, (lo + o) / 2, max(3600, 1.5 * abs(dx), 2.6 * abs(dy)))
        out.append(dict(place=place, day=f"{n}번째 장소", title=name, sec=secs.get(n, 3.6), views=[(.1, *view), (1.05, la, lo + 100 / east, 1100)], stops=[*pins, (1, name, la, lo, "l", n)],
                        photo=[(str(DIR / f"{film}-{k}.jpg"), line(k), at) for k, at in more.get(n, [(str(n), 0)])]))
    return out


if __name__ == "__main__":
    if sys.argv[1:2] == ["find"] and len(sys.argv) > 2:
        find(" ".join(sys.argv[2:]))
    elif sys.argv[1:2] == ["take"] and len(sys.argv) == 5:
        print(take(*sys.argv[2:]))
    else:
        sys.exit(__doc__)
