"""Everything an edit needs to know about the source files, extracted once and reused.

usage: .venv/bin/python -m gromedit.library          -> builds what is missing, then writes the two indexes
       .venv/bin/python -m gromedit.library add <file> <title>   -> one more song in the music list
  web/data/media/<id>-<ver>.mp4             540p preview copy (short GOP, so the editor can seek)
  web/data/media/<id>-<ver>.jpg             film strip: one 96x54 frame per second, 10 a row (photos: a 1280 px copy)
  web/data/media/{music,sfx,fonts}/         what the editor plays and draws with
  web/data/library.json                     for the browser: no paths, only ids
  out/library.json                          {"files": {id: path}, "music": {key: path}} for gromedit/project.py
<ver> comes from size and mtime: an unchanged source is never read again.
"""
import hashlib, json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image, ImageOps
from . import bgm
from .paths import FF, ROOT

DATA, MEDIA = ROOT / "web/data", ROOT / "web/data/media"
PRIVATE = ROOT / "out/library.json"
sha = lambda s: hashlib.sha1(str(s).encode()).hexdigest()


def sources():
    """(id, path, what is already known about it). Ids of scanned files are the ids of scan.json."""
    out = []
    for f in sorted(DATA.glob("*/scan.json")):
        d = json.loads(f.read_text())
        known = {k: json.loads((f.parent / f"{k}.json").read_text()) if (f.parent / f"{k}.json").exists() else {} for k in ("notes", "speech", "voice")}
        for i in d["items"]:
            if i.get("dup_of") or not Path(i["path"]).exists():
                continue
            n, note = i["name"], known["notes"].get(i["name"], {})
            out.append((i["id"], Path(i["path"]), {"kind": i["kind"], "name": n, "trip": d["name"], "time": i["time"][:16], "note": note.get("note", ""), "star": note.get("star", 1),
                        "say": [[a, b, t] for a, b, t, p in known["speech"].get(n, []) if p >= .4], "voice": [[a, b] for a, b, *_ in known["voice"].get(n, [])]}))
    for p in sorted((ROOT / "out/photos/framed").glob("*.jpg")):
        out.append((sha(p)[:10], p, {"kind": "photo", "framed": True, "name": p.name, "trip": p.name[:4], "time": p.name[:10], "note": "", "star": 1}))
    for p in sorted((ROOT / "out/samples").glob("card*.mp4")):
        out.append((sha(p)[:10], p, {"kind": "video", "card": True, "name": p.name, "trip": "", "time": "", "note": "Day card", "star": 0}))
    return out


def extract(item):
    id, path, info = item
    s = path.stat(); base = f"{id}-{sha((s.st_size, s.st_mtime_ns))[:6]}"
    meta, jpg = MEDIA / f"{base}.json", MEDIA / f"{base}.jpg"
    if not meta.exists():
        if info["kind"] == "photo":
            im = ImageOps.exif_transpose(Image.open(path)).convert("RGB"); im.thumbnail((1280, 1280)); im.save(jpg, quality=80)
            got = {"seconds": 0}
        else:
            mp4, tmp = MEDIA / f"{base}.mp4", MEDIA / f"{base}.tmp.mp4"
            subprocess.run([FF, "-v", "error", "-nostdin", "-y", "-hwaccel", "videotoolbox", "-i", str(path), "-map", "0:v:0", "-map", "0:a:0?", "-map_metadata", "-1", "-vf", "fps=30,scale=960:540:force_original_aspect_ratio=increase,crop=960:540,format=yuv420p",
                            "-c:v", "h264_videotoolbox", "-b:v", "1100k", "-g", "10", "-bf", "0", "-c:a", "aac", "-b:a", "80k", "-ac", "2", "-ar", "48000", "-movflags", "+faststart", str(tmp)], check=True)
            raw = subprocess.run([FF, "-v", "error", "-nostdin", "-i", str(tmp), "-vf", "fps=1:round=down:start_time=0,scale=96:54", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
            fr = np.frombuffer(raw, np.uint8).reshape(-1, 54, 96, 3)
            sheet = np.zeros((-(-len(fr) // 10) * 54, 960, 3), np.uint8)
            for n, x in enumerate(fr):
                sheet[n // 10 * 54:n // 10 * 54 + 54, n % 10 * 96:n % 10 * 96 + 96] = x
            Image.fromarray(sheet).save(jpg, quality=72)
            pcm = np.frombuffer(subprocess.run([FF, "-v", "quiet", "-nostdin", "-i", str(tmp), "-map", "0:a:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], capture_output=True).stdout, np.int16).astype(np.float32)
            pcm = pcm[:len(pcm) // 800 * 800].reshape(-1, 800)  # ten loudness values a second, 0-9
            loud = np.clip((20 * np.log10(np.sqrt((pcm ** 2).mean(1)) / 32768 + 1e-6) + 50) / 4, 0, 9).astype(int) if len(pcm) else []
            log = subprocess.run([FF, "-hide_banner", "-i", str(tmp)], capture_output=True, text=True).stderr
            h, m, x = log.split("Duration: ")[1].split(",")[0].split(":")
            got = {"seconds": round(int(h) * 3600 + int(m) * 60 + float(x), 2), "frames": len(fr), "peaks": "".join(map(str, loud))}
            tmp.rename(mp4)
        meta.write_text(json.dumps(got))
        print(info["name"], got["seconds"], flush=True)
    return {"id": id, "v": base, **info, **json.loads(meta.read_text())}, str(path)


def write(p, d):
    tmp = p.with_suffix(".tmp"); tmp.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":"))); tmp.replace(p)


def songs():
    """The music of both indexes."""
    (MEDIA / "music").mkdir(parents=True, exist_ok=True)
    for f in bgm.OUT.glob("*.m4a"):  # the editor hears a light copy: the full tracks took the bandwidth of the picture
        out = MEDIA / f"music/{f.stem}.m4a"
        if out.is_symlink() or not out.exists():
            out.unlink(missing_ok=True)
            subprocess.run([FF, "-v", "error", "-nostdin", "-y", "-i", str(f), "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", str(out)], check=True)
    own = bgm.mine()
    music = [{"key": k, "name": t, **({"mine": True} if k in own else {"kind": bgm.KIND[k]} if k in bgm.KIND else {})} for k, t in bgm.tracks().items() if (bgm.OUT / f"{k}.m4a").exists()]
    return music, {m["key"]: str(bgm.OUT / f"{m['key']}.m4a") for m in music}


def add(path, title):
    bgm.add(path, title)
    if not (DATA / "library.json").exists() or not PRIVATE.exists():
        return build()
    for p, m in zip((DATA / "library.json", PRIVATE), songs()):  # the files stay as they are: reading them all again takes minutes
        write(p, {**json.loads(p.read_text()), "music": m})


def build():
    MEDIA.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(2) as ex:  # more would starve an 8 GB Mac
        rows = list(ex.map(extract, sources()))
    for name in ("music", "sfx"):
        (MEDIA / name).mkdir(exist_ok=True)
    for f in (ROOT / "out/sfx").glob("*.wav"):
        link = MEDIA / "sfx" / f.name
        if not link.exists():
            link.symlink_to(f)
    from fontTools.ttLib import TTFont
    (MEDIA / "fonts").mkdir(exist_ok=True)
    for name in ("Jua-Regular", "BlackHanSans-Regular"):  # the editor shows captions in the fonts of the finished video
        if not (MEDIA / f"fonts/{name}.woff").exists():
            f = TTFont(ROOT / f"out/fonts/{name}.ttf"); f.flavor = "woff"; f.save(MEDIA / f"fonts/{name}.woff")
    music, paths = songs()
    write(DATA / "library.json", {"items": [r for r, _ in rows], "music": music, "sfx": sorted(f.stem for f in (ROOT / "out/sfx").glob("*.wav"))})
    write(PRIVATE, {"files": {r["id"]: p for r, p in rows}, "music": paths})
    print(len(rows), "files ready")


if __name__ == "__main__":
    add(*sys.argv[2:]) if sys.argv[1:2] == ["add"] else build()
