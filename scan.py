"""Read-only scan of a trip folder -> web/data/<slug>/scan.json + small frames.

usage: .venv/bin/python scan.py "<folder>" [--gap-days 3]
Originals are only ever opened for reading.
"""
import argparse, concurrent.futures as cf, datetime as dt, hashlib, json, os, re, struct, subprocess, sys, unicodedata
from pathlib import Path
import imageio_ffmpeg

FF = imageio_ffmpeg.get_ffmpeg_exe()
ROOT = Path(__file__).resolve().parent
DATA = ROOT / "web" / "data"
VIDEO = {".mp4", ".mov", ".m4v", ".avi", ".mts", ".mkv", ".3gp"}
PHOTO = {".jpg", ".jpeg", ".png", ".heic", ".heif"}
FRAMES = 5


def run(*a, **k):
    return subprocess.run([FF, "-hide_banner", "-nostdin", *map(str, a)], capture_output=True, **k)


def parse_header(text):
    """ffmpeg -i stderr -> metadata (the wheel ships no ffprobe)."""
    d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", text)
    v = re.search(r"Stream .*?Video: (\w+).*?, (\d{2,5})x(\d{2,5})(.*)", text)
    fps = re.search(r"([\d.]+) fps", v[4]) if v else None
    c = re.search(r"creation_time\s*: (\S+)", text)
    rot = re.search(r"rotation of (-?[\d.]+)", text)
    w, h = (int(v[2]), int(v[3])) if v else (0, 0)
    if rot and round(abs(float(rot[1]))) % 180 == 90:
        w, h = h, w
    created = None
    if c:
        t = dt.datetime.fromisoformat(c[1][:19])
        created = t if t.year > 1971 else None
    return dict(seconds=round(int(d[1]) * 3600 + int(d[2]) * 60 + float(d[3]), 2) if d else 0,
                codec=v[1] if v else None, w=w, h=h, fps=round(float(fps[1]), 2) if fps else 0,
                audio="Audio:" in text, gopro="GoPro" in text,
                gpmd=(re.search(r"Stream #0:(\d+)[^\n]*gpmd", text) or [None, None])[1]), created


def parse_gps(blob):
    """GoPro GPMF: first locked fix -> (UTC time, lat, lon). None if never locked."""
    pos = 0
    while (i := blob.find(b"GPSF", pos)) >= 0:
        pos = i + 4
        fix = struct.unpack(">I", blob[i + 8:i + 12])[0] if len(blob) >= i + 12 else 0
        if fix < 2:
            continue
        u, g = blob.find(b"GPSU", i, i + 200), blob.find(b"GPS5", i, i + 400)
        s = blob.rfind(b"SCAL", i, g) if g > 0 else -1
        if min(u, g, s) < 0 or len(blob) < g + 16:
            continue
        try:
            when = dt.datetime.strptime(blob[u + 8:u + 20].decode(), "%y%m%d%H%M%S")
        except ValueError:
            continue
        sl, so = struct.unpack(">ii", blob[s + 8:s + 16])
        la, lo = struct.unpack(">ii", blob[g + 8:g + 16])
        return when, round(la / sl, 5), round(lo / so, 5)


def exif_date(p):
    from PIL import Image
    try:
        with Image.open(p) as im:
            e = im.getexif()
            s = e.get_ifd(0x8769).get(36867) or e.get(306)
        return dt.datetime.strptime(s[:19], "%Y:%m:%d %H:%M:%S") if s else None
    except Exception:  # Pillow cannot open HEIC; macOS sips can
        m = re.search(r"creation: (\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)",
                      subprocess.run(["sips", "-g", "creation", str(p)], capture_output=True, text=True).stdout)
        return dt.datetime(*map(int, m.groups())) if m else None


def name_date(name):
    m = re.search(r"(20\d{2})[-_]?([01]\d)[-_]?([0-3]\d)[-_ T]?([0-2]\d)?([0-5]\d)?([0-5]\d)?", name)
    try:
        return dt.datetime(*[int(x or 0) for x in m.groups()]) if m else None
    except ValueError:
        return None


def md5(p):
    h = hashlib.md5()
    with open(p, "rb") as f:
        while b := f.read(1 << 22):
            h.update(b)
    return h.hexdigest()


def scan_one(path, folder, out):
    st = path.stat()
    kind = "video" if path.suffix.lower() in VIDEO else "photo"
    fid = hashlib.md5(str(path.relative_to(folder)).encode()).hexdigest()[:10]
    r = dict(id=fid, path=str(path), name=path.name, kind=kind, bytes=st.st_size, frames=[], warn=[])
    created = None
    if kind == "video":
        meta, created = parse_header(run("-i", path).stderr.decode("utf8", "replace"))
        gp = meta.pop("gpmd")
        r |= meta
        if not r["seconds"]:
            r["warn"].append("cannot read the video")
        elif gp:
            fix = parse_gps(run("-v", "error", "-i", path, "-map", f"0:{gp}", "-c", "copy", "-f", "rawvideo", "-").stdout)
            if fix:
                r["gps_utc"], r["lat"], r["lon"] = fix[0].isoformat(), fix[1], fix[2]
        for n in range(FRAMES if r["seconds"] else 0):
            t = r["seconds"] * (n + .5) / FRAMES
            f = out / f"{fid}_{n}.jpg"
            if not f.exists():
                run("-v", "error", "-y", "-ss", f"{t:.2f}", "-i", path, "-frames:v", 1, "-vf", "scale=400:-2", "-q:v", 5, f)
            if f.exists():
                r["frames"].append([f.name, round(t, 1)])
    else:
        created = exif_date(path)
        f = out / f"{fid}_0.jpg"
        if not f.exists():  # sips is built into macOS and reads HEIC + EXIF rotation
            subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "60", "-Z", "400", str(path), "--out", str(f)], capture_output=True)
        if f.exists():
            r["frames"] = [[f.name, 0]]
        else:
            r["warn"].append("cannot make a preview")
    r["date_from"] = "metadata" if created else "filename" if name_date(path.name) else "mtime"
    r["time"] = (created or name_date(path.name) or dt.datetime.fromtimestamp(st.st_mtime)).isoformat()[:19]
    return r


def group_days(items, gap):
    """Number shooting days; start a new part after a gap of more than `gap` days."""
    part, day, prev = 1, 0, None
    for r in items:
        d = dt.date.fromisoformat(r["time"][:10])
        if d != prev:
            if prev and (d - prev).days > gap:
                part, day = part + 1, 0
            day, prev = day + 1, d
        r["part"], r["day"] = part, day


def fix_clock(items):
    """A camera with a reset clock (e.g. 2016 for a 2022 trip): shift whole days to the GPS date."""
    off = sorted((dt.datetime.fromisoformat(r["gps_utc"]) - dt.datetime.fromisoformat(r["time"])).total_seconds()
                 for r in items if r.get("gps_utc"))
    days = round(off[len(off) // 2] / 86400) if off else 0
    if days:
        for r in items:
            if r.get("gopro") or r["name"].startswith(("GOPR", "GP")):
                r["camera_time"] = r["time"]
                r["time"] = (dt.datetime.fromisoformat(r["time"]) + dt.timedelta(days=days)).isoformat()
                r["date_from"] = "gps"
    return days


def sheets(items, out):
    """Contact sheets, 14 clips each, for Claude to look at in one Read."""
    from PIL import Image, ImageDraw
    for old in out.glob("sheet_*.jpg"):
        old.unlink()
    it = [r for r in items if r["frames"] and "dup_of" not in r]
    for k in range(0, len(it), 14):
        im = Image.new("RGB", (1500, 1050), "white")
        dr = ImageDraw.Draw(im)
        for i, r in enumerate(it[k:k + 14]):
            x, y = i % 2 * 750, i // 2 * 150
            dr.text((x + 2, y), f"{r['name']}  part{r['part']} day{r['day']} {r['time'][11:16]} {r.get('seconds', '')}s".encode("ascii", "replace").decode(), fill="black")
            for j, (n, _) in enumerate(r["frames"]):
                with Image.open(out / n) as g:
                    g.thumbnail((148, 134))
                    im.paste(g, (x + j * 149, y + 13))
        im.save(out / f"sheet_{k // 14:02}.jpg", quality=85)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("--gap-days", type=int, default=3)
    a = ap.parse_args()
    folder = Path(a.folder).expanduser().resolve()
    if not folder.is_dir():
        sys.exit(f"folder not found: {folder}")
    name = unicodedata.normalize("NFC", folder.name)
    slug = re.sub(r"\W+", "-", name).strip("-").lower() + "-" + hashlib.md5(str(folder).encode()).hexdigest()[:4]
    out = DATA / slug
    out.mkdir(parents=True, exist_ok=True)
    files = [p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() in VIDEO | PHOTO
             and not p.name.startswith(".") and ".photoslibrary" not in str(p)]
    with cf.ThreadPoolExecutor(4) as ex:
        items = sorted(ex.map(lambda p: scan_one(p, folder, out), files), key=lambda r: (r["time"], r["name"]))
    sizes = {}
    for r in items:
        sizes.setdefault(r["bytes"], []).append(r)
    for same in (g for g in sizes.values() if len(g) > 1):
        seen = {}
        for r in sorted(same, key=lambda r: (len(r["name"]), r["name"])):
            k = md5(r["path"])
            if k in seen:
                r["dup_of"] = seen[k]
            else:
                seen[k] = r["name"]
    shifted = fix_clock(items)
    group_days(items, a.gap_days)
    sheets(items, out)
    doc = dict(clock_shift_days=shifted, slug=slug, name=name, folder=str(folder), scanned=dt.datetime.now().isoformat()[:16], items=items)
    (out / "scan.json").write_text(json.dumps(doc, ensure_ascii=False))
    index = [dict(slug=s["slug"], name=s["name"], folder=s["folder"], videos=sum(i["kind"] == "video" for i in s["items"]),
                  photos=sum(i["kind"] == "photo" for i in s["items"]))
             for s in (json.loads(p.read_text()) for p in sorted(DATA.glob("*/scan.json")))]
    (DATA / "index.json").write_text(json.dumps(index, ensure_ascii=False))
    v = [r for r in items if r["kind"] == "video"]
    print(f"{name}: {len(v)} videos {sum(r['seconds'] for r in v)/60:.1f} min, {len(items)-len(v)} photos, "
          f"{sum('dup_of' in r for r in items)} duplicates -> {out/'scan.json'}")


if __name__ == "__main__":
    main()
