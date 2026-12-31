"""Day card on a simplified real map: the route draws itself from stop to stop at their GPS positions.
The map is out/maps/<place>.json, an Overpass answer ("out geom") with coastline, main roads, railway, woods, parks and water.
Map data © OpenStreetMap contributors (ODbL): the credit is drawn on the card and must stay readable.
Between stops the line follows the shortest way along the main roads on the map; nobody recorded the streets really taken."""
import heapq, json, math, subprocess, sys
from functools import cache
from PIL import Image, ImageDraw, ImageFont
from .paths import FF, ROOT

# BOX: {place: (west, south, east, north)} of the land, where it does not simply go on to the east. CARDS: {film: [dict(arguments of mapcard, without key), ...]}
try:
    from cards import BOX, CARDS  # cards.py in the repository folder, not in Git: it holds real trips
except ModuleNotFoundError:
    BOX, CARDS = {}, {}

FONT, WORK = "/System/Library/Fonts/AppleSDGothicNeo.ttc", ROOT / "out/samples"

SEA, LAND, GREEN, ROAD, RAIL, INK, ROUTE, EAT = "#a8d4e6", "#f6efdf", "#cfe2b8", "#ffffff", "#b9ab97", "#2b2a33", "#ff5a3c", "#d99100"
WIDTH = {"motorway_link": 3, "trunk_link": 3, "primary_link": 3, "motorway": 34, "trunk": 34, "primary": 30, "secondary": 24, "tertiary": 15, "residential": 9, "unclassified": 9, "pedestrian": 9, "living_street": 9}  # metres on the ground, wider than real so they read


def close(chain, box):
    """Coastline keeps land on its left: an open chain becomes a polygon by walking the outer box counter-clockwise from its end to its start."""
    if chain[0] == chain[-1]:
        return chain
    x0, y0, x1, y1 = box
    corners = [(x1, y0), (x1, y1), (x0, y1), (x0, y0)]  # the corner that ends the south, east, north and west side
    side = lambda p: min(range(4), key=lambda i: (p[1] - y0, x1 - p[0], y1 - p[1], p[0] - x0)[i])
    a, b, out = side(chain[-1]), side(chain[0]), []
    while a != b:
        out.append(corners[a]); a = (a + 1) % 4
    return chain + out


def join(ways):
    """Ways that share an end become one line."""
    out, todo = [], list(ways)
    while todo:
        c = todo.pop()
        while hit := next((w for w in todo if w[0] == c[-1] or w[-1] == c[0]), None):
            todo.remove(hit); c = c + hit[1:] if hit[0] == c[-1] else hit[:-1] + c
        out.append(c)
    return out


def rings(ways):
    """Closed outlines of an area whose border is cut into ways, drawn in either direction."""
    todo, out = [list(w) for w in ways], []
    while todo:
        c = todo.pop()
        while c[0] != c[-1] and (hit := next((w for w in todo if c[-1] in (w[0], w[-1])), None)):
            todo.remove(hit); c += (hit if hit[0] == c[-1] else hit[::-1])[1:]
        out += [c] if c[0] == c[-1] else []
    return out




@cache
def shapes(place):
    els = json.loads((ROOT / f"out/maps/{place}.json").read_text())["elements"]
    line = lambda e: [(g["lon"], g["lat"]) for g in e["geometry"]]
    ways = [(e["tags"], line(e)) for e in els if e["type"] == "way"]
    area = lambda e, role: rings([line(m) for m in e["members"] if m["role"] == role and m.get("geometry")])
    ways += [(e["tags"], w) for e in els if e["type"] == "relation" for w in area(e, "outer")]
    coast = join(w for t, w in ways if t.get("natural") == "coastline")
    xs, ys = [x for c in coast for x, _ in c], [y for c in coast for _, y in c]
    box = BOX.get(place) or (min(xs), min(ys), max(xs) + .2, max(ys))  # the mainland goes on to the east
    ring = lambda key, vals: [w for t, w in ways if t.get(key) in vals and w[0] == w[-1]]
    x0, y0, x1, y1 = box
    return dict(land=[close(c, box) for c in coast] or [[(x0, y0), (x1, y0), (x1, y1), (x0, y1)]],  # inland: all land
                green=ring("natural", ["wood"]) + ring("leisure", ["park"]), water=ring("natural", ["water"]),
                isle=[w for e in els if e["type"] == "relation" and e["tags"].get("natural") == "water" for w in area(e, "inner")],
                roads=sorted(((WIDTH[t["highway"]], w, "bridge" in t) for t, w in ways if t.get("highway") in WIDTH), key=lambda r: r[0]), rail=[w for t, w in ways if t.get("railway") == "rail"])


def metres(a, b):
    return math.hypot((a[0] - b[0]) * 111320 * math.cos(math.radians(a[1])), (a[1] - b[1]) * 110950)


def route(roads, a, b, bridges=False):
    """Shortest way along the roads from a to b; a straight line when the roads make it a long detour."""
    near, walk = {}, metres(a, b) < 1000 and not bridges
    for _, w, bridge in roads:
        if walk and bridge:  # a short leg on foot must not jump up to a bridge overhead
            continue
        for p, q in zip(w, w[1:]):
            d = metres(p, q); near.setdefault(p, []).append((q, d)); near.setdefault(q, []).append((p, d))
    def net(p):  # every point the roads reach from p
        seen, todo = {p}, [p]
        while todo:
            for q, _ in near[todo.pop()]:
                if q not in seen:
                    seen.add(q); todo.append(q)
        return seen
    start, end = (min(near, key=lambda p: metres(p, x)) for x in (a, b))
    if end not in net(start):  # one of them is on a cut-off piece of road: cross a bridge after all, or use the main network
        if walk:
            return route(roads, a, b, True)
        left, main = set(near), set()
        while len(left) > len(main):
            n = net(next(iter(left))); left -= n; main = max(main, n, key=len)
        start, end = (min(main, key=lambda p: metres(p, x)) for x in (a, b))
    best, came, todo = {start: 0}, {}, [(0, start)]
    while todo:
        d, p = heapq.heappop(todo)
        if p == end:
            break
        for q, e in near[p]:
            if d + e < best.get(q, 1e9):
                best[q], came[q] = d + e, p; heapq.heappush(todo, (d + e, q))
    way = [end]
    while way[-1] in came:
        way.append(came[way[-1]])
    way = [a, *way[::-1], b]
    return way if way[1] == start and sum(map(metres, way, way[1:])) < 1.7 * metres(a, b) else [a, b]


def part(way, k):
    """The first k (0-1) of a way, by length."""
    left, out = k * sum(map(metres, way, way[1:])), way[:1]
    for p, q in zip(way, way[1:]):
        d = metres(p, q)
        if d >= left:
            return out + [(p[0] + (q[0] - p[0]) * left / d, p[1] + (q[1] - p[1]) * left / d)] if d else out
        out.append(q); left -= d
    return out


def ease(x):
    x = min(1, max(0, x)); return x * x * (3 - 2 * x)


TIP = 420  # how far down the bubble its tail points


def speech(path, credit, font, Z):
    """The bubble with the photo; its tail ends at the left edge, TIP below the top."""
    im = Image.new("RGBA", (830 * Z, 590 * Z)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((50 * Z, 0, 830 * Z - 1, 590 * Z - 1), 30 * Z, fill=INK)
    d.polygon([(0, TIP * Z), (54 * Z, (TIP - 45) * Z), (54 * Z, (TIP + 25) * Z)], fill=INK)
    w, h = 744 * Z, 496 * Z
    mask = Image.new("L", (w, h)); ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), 18 * Z, fill=255)
    im.paste(Image.open(path).convert("RGB").resize((w, h), Image.Resampling.LANCZOS), (68 * Z, 18 * Z), mask)
    d.text((812 * Z, 552 * Z), credit, font=font, fill="white", anchor="rm")
    return im


def mapcard(place, day, title, stops, views, sec, key, marks=(), food=(), train=False, photo=None):
    """stops: [(second it is reached, name, lat, lon, label side "l" "r" "t" "b", number on the pin if not 1, 2, 3...)]; views: [(second, lat, lon, width in metres)]; marks: [(name, lat, lon)]; food: names of the stops with a yellow pin; train: follow the railway, not the roads; photo: [(path of a 3:2 photo, credit line, second it takes over)] in a speech bubble that opens at the last stop, which should sit left of the middle"""
    m, path, Z = shapes(place), WORK / f"cardmap{key}-{day}.mp4", 2  # gromedit/library.py lists card*.mp4; drawn at twice the size, then halved for smooth edges
    F = lambda s: ImageFont.truetype(FONT, s * Z, index=6)
    big, mid, small, tiny = F(92), F(50), F(40), F(22)
    p = subprocess.Popen([FF, "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "1920x1080", "-r", "30", "-i", "-",
                          "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", str(path)], stdin=subprocess.PIPE)
    base = last = None
    bubbles = [(at, speech(src, credit, F(22), Z)) for src, credit, at in photo or []]
    at = [(st[3], st[2]) for st in stops]
    legs = [route([(0, w, False) for w in m["rail"]] if train else m["roads"], a, b) for a, b in zip(at, at[1:])]
    for f in range(round(sec * 30)):
        t = f / 30
        a, b = next(((a, b) for a, b in zip(views, views[1:]) if t < b[0]), (views[-1], views[-1]))
        k = ease((t - a[0]) / (b[0] - a[0])) if b[0] > a[0] else 0
        lat, lon, wide = a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] * (b[3] / a[3]) ** k
        s = 1920 * Z / wide  # pixels per metre
        X = lambda q: (960 * Z + (q[0] - lon) * 111320 * math.cos(math.radians(lat)) * s, 540 * Z - (q[1] - lat) * 110950 * s)
        if (lat, lon, wide) != last:
            last, base = (lat, lon, wide), Image.new("RGB", (1920 * Z, 1080 * Z), SEA); d = ImageDraw.Draw(base)
            for name, col in (("land", LAND), ("green", GREEN), ("water", SEA), ("isle", LAND)):
                for w in m[name]:
                    d.polygon([X(q) for q in w], fill=col)
            for wide_m, w, _ in m["roads"]:
                d.line([X(q) for q in w], fill=ROAD, width=max(3 * Z, round(wide_m * s)), joint="curve")
            for w in m["rail"]:
                d.line([X(q) for q in w], fill=RAIL, width=3 * Z, joint="curve")
            for name, la, lo in marks:
                d.text(X((lo, la)), name, font=small, fill="#7d8f6c", anchor="mm")
        im = base.copy(); d = ImageDraw.Draw(im)
        xy, n = [X(q) for q in at], sum(t >= st[0] for st in stops)
        done = [q for leg in legs[:max(0, n - 1)] for q in leg]
        if 0 < n < len(stops):
            done += part(legs[n - 1], ease((t - stops[n - 1][0]) / (stops[n][0] - stops[n - 1][0])))
        done = [X(q) for q in done]
        if len(done) > 1:
            d.line(done, fill="white", width=22 * Z, joint="curve"); d.line(done, fill=ROUTE, width=12 * Z, joint="curve")
        if 0 < n < len(stops):
            (x, y), r = done[-1], 15 * Z
            d.ellipse((x - r, y - r, x + r, y + r), fill=ROUTE, outline="white", width=4 * Z)
        for i in range(n):
            (x, y), name, side = xy[i], stops[i][1], stops[i][4]
            r = (24 + 14 * max(0, 1 - (t - stops[i][0]) / .2)) * Z  # each stop lands with a small bounce
            d.ellipse((x - r, y - r, x + r, y + r), fill=EAT if name in food else ROUTE, outline="white", width=5 * Z)
            no = str(stops[i][5] if len(stops[i]) > 5 else i + 1)
            d.text((x, y), no, font=F(30 if len(no) < 2 else 24), fill="white", anchor="mm")
            w, h, g = d.textlength(name, font=small) + 36 * Z, 62 * Z, 38 * Z
            lx, ly = {"r": (x + g, y - h / 2), "l": (x - g - w, y - h / 2), "t": (x - w / 2, y - g - h), "b": (x - w / 2, y + g)}[side]
            d.rounded_rectangle((lx, ly, lx + w, ly + h), 16 * Z, fill=INK); d.text((lx + w / 2, ly + h / 2), name, font=small, fill="white", anchor="mm")
        if bubbles and (k := (t - stops[-1][0] - .15) / .25) > 0:  # opens a little too large, then settles
            bubble = [b for at, b in bubbles if at <= t or at == bubbles[0][0]][-1]
            k = max(.05, ease(k) * (1 + .3 * max(0, 1 - k)))
            b = bubble.resize((round(bubble.width * k), round(bubble.height * k)), Image.Resampling.BILINEAR) if k != 1 else bubble
            im.paste(b, (round(xy[-1][0] + 34 * Z), round(xy[-1][1] - TIP * Z * k)), b)
        w = max(d.textlength(title, font=big), 300 * Z)
        d.rounded_rectangle((70 * Z, 64 * Z, 150 * Z + w, 280 * Z), 28 * Z, fill=INK)
        d.text((110 * Z, 88 * Z), f"DAY {day}" if isinstance(day, int) else day, font=mid, fill="#f0b93a"); d.text((108 * Z, 152 * Z), title, font=big, fill="white")
        d.text((1896 * Z, 1062 * Z), "© OpenStreetMap contributors", font=tiny, fill="#5c6670", anchor="rs")
        p.stdin.write(im.resize((1920, 1080), Image.Resampling.BOX).tobytes())
    p.stdin.close()
    if p.wait():
        sys.exit("map card render failed")
    return str(path)


if __name__ == "__main__":  # usage: .venv/bin/python -m gromedit.mapcard 26   first a self-check: an open coast running south keeps the east as land; one running east keeps the north
    assert close([(5, 10), (5, 0)], (0, 0, 10, 10)) == [(5, 10), (5, 0), (10, 0), (10, 10)]
    assert close([(0, 5), (5, 10)], (0, 0, 10, 10)) == [(0, 5), (5, 10), (0, 10)]
    grid = [(9, [(0, 0), (0, .01), (.01, .01)], False), (9, [(0, 0), (.05, 0)], False)]
    assert route(grid, (0, 0), (.01, .01)) == [(0, 0), (0, 0), (0, .01), (.01, .01), (.01, .01)]
    assert route(grid + [(9, [(.01, .0101), (.0101, .0101)], False)], (0, 0), (.01, .0101))[-2] == (.01, .01)
    assert (.005, 0) in route([(9, [(0, 0), (.004, 0)], False), (9, [(.004, 0), (.005, 0)], True), (9, [(.005, 0), (.006, 0)], False)], (0, 0), (.006, 0))
    assert part([(0, 0), (0, 1), (0, 2)], .75) == [(0, 0), (0, 1), (0, 1.5)]
    assert rings([[(0, 0), (1, 0)], [(0, 0), (1, 1)], [(1, 0), (1, 1)]])[0][0] in ((0, 0), (1, 0), (1, 1))
    for card in CARDS.get("".join(sys.argv[1:]), []):
        print(mapcard(key=sys.argv[1], **card))
