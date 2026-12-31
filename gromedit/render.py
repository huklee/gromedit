"""Render a cut list (JSON) to one YouTube-ready MP4. Originals are only read.

usage: .venv/bin/python -m gromedit.render cut.json
cut.json: {"output": "out/x.mp4", "size": [1920,1080], "fps": 30, "look": "natural|warm|film|bright",
  "title": "제목", "subtitle": "2026.05", "bgm": "/path.mp3" (optional), "bgm_gain": 0.35, "bitrate": "14M",
  "caption_style": "plain|box|big", "bars": false (cinema bars), "dip": 0 (seconds of fade at every cut),
  "clips": [{"path": "...", "in": 3.0, "out": 6.5, "caption": "노트르담", "gain": 1.0,
             "speed": 1, "rotate": 0|180, "focus": 0.5 (crop centre), "stabilize": false,
             "subs": [[1.2, 3.0, "말 자막", "0x8FD8FF" (optional speaker colour)]] (times in the source clip), "note": "속마음 자막" (yellow),
             "narr": [[0, 4, "풍경 설명"]] (narrator lines, times in the finished clip),
             "pop": "큰 강조 자막" (bounces in), "hud": "오늘 걸음: 2만 보" (top right, stays), "sfx": [[0.2, "ding"]] (sounds from gromedit/sfx.py, finished-clip time),
             "freeze": true (hold the first frame for out-in seconds), "title"/"subtitle" (a title on this clip instead of the first), "title_color": "0xFFE14D" (the label behind the subtitle),
             "gamma": 1.6 (brighten a night shot), "tag": "1일차 | 노트르담" (top left), "zoom": 1.0, "zoom_y": 0.4, "music": 0.3 (music level for this clip),
             "bgm": "/path2.mp3" (switch to this track from this clip on; a track used again resumes where it stopped), "bgm_in": 32.5 (start that track here, in seconds), "bgm_fade_in"/"bgm_fade_out": true (2 s; the last track always fades out with the film)}]}
Photos work too: give "in": 0 and "out": seconds to hold.
"""
import hashlib, inspect, json, re, shutil, subprocess, sys, tempfile, wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import ImageFont
from .paths import FF, ROOT

FONT = ROOT / "out" / "caption-bold.ttf"
SFX = FONT.parent / "sfx"
HEAVY = FONT.parent / "title-heavy.ttf"
JUA, LOUD = FONT.parent / "fonts/Jua-Regular.ttf", FONT.parent / "fonts/BlackHanSans-Regular.ttf"  # free OFL fonts for jokes, see README
LOOK = {"natural": "", "warm": "eq=saturation=1.08,colorbalance=rm=0.04:bm=-0.04",
        "film": "eq=contrast=0.94:saturation=0.88:gamma=1.04,vignette=PI/6", "bright": "eq=gamma=1.25:saturation=1.05"}
PHOTO = {".jpg", ".jpeg", ".png", ".heic", ".heif"}


def ff(*a, cwd):
    p = subprocess.run([FF, "-hide_banner", "-nostdin", "-v", "error", "-y", *map(str, a)], cwd=cwd, capture_output=True, text=True)
    if p.returncode:
        sys.exit(f"ffmpeg failed: {p.stderr[-1500:]}")


def bold_font():
    """drawtext can only open face 0 (Regular) of a .ttc, so save the Bold and Heavy faces once."""
    for path, face in ((FONT, 6), (HEAVY, 16)):
        if not path.exists():
            from fontTools.ttLib import TTCollection
            path.parent.mkdir(exist_ok=True)
            TTCollection("/System/Library/Fonts/AppleSDGothicNeo.ttc")[face].save(path)


def check(cut):
    if cut.get("look", "natural") not in LOOK:
        sys.exit(f"unknown look: {cut['look']} (use {', '.join(LOOK)})")
    if not cut["clips"]:
        sys.exit("no clips")
    for c in cut["clips"]:
        if not Path(c["path"]).is_file():
            sys.exit(f"missing clip: {c['path']}")
        if not 0 <= c["in"] < c["out"]:
            sys.exit(f"bad in/out: {c['path']} {c['in']}-{c['out']}")
    for b in [x["bgm"] for x in [cut, *cut["clips"]] if x.get("bgm")]:
        if not Path(b).expanduser().is_file():
            sys.exit(f"missing bgm: {b}")


def text(tmp, name, value, size, y, extra="", x="(w-tw)/2", color="white", font=FONT, grow=""):
    (tmp / name).write_text(value, encoding="utf8")  # textfile avoids every drawtext escaping trap
    return f"drawtext=fontfile={font}:textfile={name}:expansion=none:fontsize={grow or size}:fontcolor={color}:line_spacing=10:text_align=C:borderw={max(2, size // 14)}:bordercolor=black@0.8:x={x}:y={y}{extra}"


def heading(tmp, i, title, subtitle, color, w, u, extra):
    """The title: huge, bottom left, with the subtitle on a coloured label above it. web/player.js cover() draws the same."""
    lines = title.split("\n")
    font = ImageFont.truetype(str(HEAVY), 230)
    size = int(230 * min(u, (w - 200 * u) / max(1, *map(font.getlength, lines))))
    out = [text(tmp, f"title{i}.txt", title, size, f"h-th-{int(110 * u)}", f":borderw=0:line_spacing=0:text_align=L:shadowx={int(5 * u)}:shadowy={int(7 * u)}:shadowcolor=black@0.45{extra}", x=int(100 * u), font=HEAVY)]
    if subtitle:
        r, g, b = bytes.fromhex(color[2:])
        up = int(110 * u + size * (1.153 + 1.2 * (len(lines) - 1)))
        out.append(text(tmp, f"sub{i}.txt", subtitle, int(62 * u), f"h-th-{up}", f":borderw=0:text_align=L:box=1:boxcolor={color}:boxborderw={int(20 * u)}{extra}", x=int(128 * u), color="0x1B1B22" if .299 * r + .587 * g + .114 * b > 140 else "white"))
    return out


def length(cut, c):
    """Finished seconds in whole frames; hundreds of cuts would otherwise drift away from the music and effects."""
    fps = cut.get("fps", 30)
    return max(1, round((c["out"] - c["in"]) / c.get("speed", 1) * fps)) / fps


def segment(cut, c, i, tmp):
    w, h = cut.get("size", [1920, 1080])
    fps, speed, dur, u = cut.get("fps", 30), c.get("speed", 1), length(cut, c), min(w, h) / 1080
    sec = dur * speed + .1  # a little extra so the last frame always exists
    src, photo = Path(c["path"]), Path(c["path"]).suffix.lower() in PHOTO
    if photo:
        subprocess.run(["sips", "-s", "format", "jpeg", str(src), "--out", str(tmp / f"p{i}.jpg")], capture_output=True, check=True)
        inp = ["-loop", 1, "-t", sec, "-i", f"p{i}.jpg"]
    else:
        inp = ["-ss", c["in"], "-t", sec, "-i", src]
        if c.get("freeze"):
            ff("-ss", c["in"], "-i", src, "-frames:v", 1, "-q:v", 2, f"p{i}.jpg", cwd=tmp)
            inp, photo = ["-loop", 1, "-t", sec, "-i", f"p{i}.jpg"], True
    has_audio = not photo and "Audio:" in subprocess.run([FF, "-hide_banner", "-i", str(src)], capture_output=True).stderr.decode("utf8", "replace")
    vf = []
    if c.get("stabilize") and not photo:
        ff(*inp, "-vf", f"vidstabdetect=result=s{i}.trf", "-f", "null", "-", cwd=tmp)
        vf.append(f"vidstabtransform=input=s{i}.trf:smoothing=20:zoom=3")
    if c.get("rotate") == 180:
        vf.append("hflip,vflip")
    f = c.get("focus", .5)
    vf += [f"scale={w}:{h}:force_original_aspect_ratio=increase:out_range=tv:out_color_matrix=bt709", f"crop={w}:{h}:(iw-{w})*{f}:(ih-{h})/2",
           *([f"crop=iw/{c['zoom']}:ih/{c['zoom']}:(iw-ow)*{f}:(ih-oh)*{c.get('zoom_y', .4)},scale={w}:{h}"] if c.get("zoom", 1) > 1 else []), f"setpts=PTS/{speed}", f"fps={fps}"]
    if c.get("push"):  # slow zoom so a still does not look frozen
        vf.append(f"scale=w='trunc(iw*(1+{c['push']}*t/{dur:.3f})/2)*2':h=-2:eval=frame,crop={w}:{h}")
    if LOOK[cut.get("look", "natural")]:
        vf.append(LOOK[cut["look"]])
    if c.get("gamma"):
        vf.append(f"eq=gamma={c['gamma']}")
    if c.get("freeze"):
        vf.append("eq=saturation=0.25:contrast=1.08")
    title, subtitle = (c["title"], c.get("subtitle")) if c.get("title") else (cut.get("title"), cut.get("subtitle")) if i == 0 else ("", "")
    if title:
        a = f":alpha='if(lt(t,.4),{'1' if c.get('title') and i == 0 else 't/.4'},if(gt(t,{dur - .4:.2f}),max(0,({dur:.2f}-t)/.4),1))'"
        vf += heading(tmp, i, title, subtitle, c.get("title_color", "0xFFE14D"), w, u, a)
    if cut.get("bars"):
        b = round((h - w / 2.35) / 2)
        vf.append(f"drawbox=0:0:iw:{b}:black:fill,drawbox=0:ih-{b}:iw:{b}:black:fill")
    if c.get("caption"):
        style = cut.get("caption_style", "plain")
        low = 480 if h > w else 190 if cut.get("bars") else 90
        vf.append(text(tmp, f"c{i}.txt", c["caption"], int((96 if style == "big" else 62) * u), f"h-th-{int(low * u)}",
                       f":box=1:boxcolor=black@0.6:boxborderw={int(18 * u)}" if style == "box" else ""))
    if c.get("tag"):
        vf.append(text(tmp, f"g{i}.txt", c["tag"], int(40 * u), int(56 * u), f":box=1:boxcolor=black@0.55:boxborderw={int(14 * u)}", x=int(60 * u)))
    if c.get("hud"):
        vf.append(text(tmp, f"h{i}.txt", c["hud"], int(50 * u), int(50 * u), f":box=1:boxcolor=0x1B2A6B@0.85:boxborderw={int(16 * u)}", x=f"w-tw-{int(60 * u)}", color="0xFFE14D", font=JUA))
    for n, (a, b, line, *hue) in enumerate(c.get("subs", [])):
        a, b = max(0, (a - c["in"]) / speed), min(dur, (b - c["in"]) / speed)
        if b > a:
            vf.append(text(tmp, f"s{i}_{n}.txt", line, int(60 * u), f"h-th-{int(70 * u)}", f":enable='between(t,{a:.2f},{b - .01:.2f})'", color=hue[0] if hue else "white"))
    for n, (a, b, line) in enumerate(c.get("narr", [])):
        alpha = f":alpha='clip(min((t-{a:.2f})/0.1,({b:.2f}-t)/0.1),0,1)':box=1:boxcolor=black@0.45:boxborderw={int(18 * u)}"
        vf.append(text(tmp, f"r{i}_{n}.txt", line, int(52 * u), f"h-th-{int(92 * u)}", alpha))
    if c.get("note"):  # sits above the speech line so both can show
        vf.append(text(tmp, f"n{i}.txt", c["note"], int(64 * u), f"h-th-{int((170 if c.get('subs') else 90) * u)}", color="0xFFD84A", font=JUA if JUA.exists() else FONT))
    if c.get("pop"):
        size = int(min(118, 1700 / len(c["pop"])) * u)
        vf.append(text(tmp, f"k{i}.txt", c["pop"], size, f"h-{int(250 * u)}-th/2", color="0xFFE14D", font=LOUD, grow=f"'{size}*(1+0.45*max(0,1-t/0.16))'"))
    if cut.get("dip") and dur > 3 * cut["dip"]:
        vf.append(f"fade=in:d={cut['dip']},fade=out:st={dur - cut['dip']:.2f}:d={cut['dip']}")
    if i == len(cut["clips"]) - 1:
        vf.append(f"fade=out:st={max(0, dur - .6):.2f}:d=0.6")
    # exact length is set inside the filters: -frames:v on the output dropped the last 0.3 s of speech still inside dynaudnorm
    vf.append(f"tpad=stop_mode=clone:stop_duration=1,trim=end_frame={round(dur * fps)}")
    # every segment needs identical H.264 headers or the stream-copy concat shows black
    vf.append("setsar=1,format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709")
    if has_audio:
        tempo, s = [], speed
        while s > 2:
            tempo.append("atempo=2"); s /= 2
        while s < .5:
            tempo.append("atempo=0.5"); s *= 2
        # 30 ms edges stop clicks at hard cuts
        voice = ["highpass=f=90", "dynaudnorm=f=300:g=9:m=5"] if c.get("subs") else []  # lift quiet talking
        # sound that starts a few ms after the picture made the cut's audio that much shorter, and every later cut early
        af = ",".join(["aresample=async=1:first_pts=0", *voice, *tempo, f"atempo={s}", f"volume={c.get('gain', 1)}", f"apad=whole_dur={dur:.4f}", f"atrim=0:{dur:.4f}", f"afade=in:d=0.03,afade=out:st={max(0, dur - .03):.3f}:d=0.03"])
        audio = ["-map", "0:v:0", "-map", "0:a:0", "-af", af]
    else:
        inp += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
        audio = ["-map", "0:v:0", "-map", "1:a:0", "-af", f"atrim=0:{dur:.4f}"]
    ff(*inp, *audio, "-vf", ",".join(vf), "-c:v", "h264_videotoolbox", "-bf", 0, "-b:v", cut.get("bitrate", "14M"),
       "-c:a", "pcm_s16le", "-ar", 48000, "-ac", 2, f"seg{i:03}.mov", cwd=tmp)


CACHE, KEEP = FONT.parent / "cache", 2.5e9  # encoded cuts and how many bytes of them to keep


def cached(cut, c, i, tmp):
    """Encode one cut, or reuse it if nothing that shows or sounds in it has changed. Music and effects are mixed later."""
    s, last = Path(c["path"]).stat(), i == len(cut["clips"]) - 1
    look = {k: v for k, v in cut.items() if k not in ("clips", "output", "bgm", "bgm_gain") and (i == 0 or k not in ("title", "subtitle"))}
    clip = {k: v for k, v in c.items() if k not in ("music", "bgm", "bgm_in", "bgm_fade_in", "bgm_fade_out", "sfx")}
    code = "".join(inspect.getsource(f) for f in (segment, text, length, *([heading] if c.get("title") or i == 0 else [])))
    key = hashlib.sha1(json.dumps([look, clip, i == 0, last, s.st_size, s.st_mtime_ns, code], sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    hit = CACHE / f"{key}.mov"
    if hit.exists():
        hit.touch()
    else:
        segment(cut, c, i, tmp)
        shutil.move(tmp / f"seg{i:03}.mov", tmp / f"new{i:03}.mov"); shutil.move(tmp / f"new{i:03}.mov", hit)
    (tmp / f"seg{i:03}.mov").hardlink_to(hit)


def trim():
    size = 0
    for s, f in sorted(((f.stat(), f) for f in CACHE.glob("*.mov")), key=lambda x: -x[0].st_mtime):
        size += s.st_size
        if size > KEEP:
            f.unlink()


def make(cut):
    check(cut)
    CACHE.mkdir(parents=True, exist_ok=True)
    bold_font()
    out = Path(cut["output"]).expanduser()
    out = out if out.is_absolute() else ROOT / out
    if out.resolve() in {Path(c["path"]).resolve() for c in cut["clips"]}:
        sys.exit("output would overwrite an original")
    total, fps = sum(length(cut, c) for c in cut["clips"]), cut.get("fps", 30)
    out.parent.mkdir(parents=True, exist_ok=True)
    need = total * 14e6 / 8 * 2.5 + 3e8
    if shutil.disk_usage(out.parent).free < need:
        sys.exit(f"not enough disk space: need about {need / 1e9:.1f} GB free")
    with tempfile.TemporaryDirectory(dir=out.parent) as t:
        tmp = Path(t)
        with ThreadPoolExecutor(3) as ex:
            for n, _ in enumerate(ex.map(lambda x: cached(cut, x[1], x[0], tmp), enumerate(cut["clips"])), 1):
                print(f"PROGRESS {n}/{len(cut['clips'])}", flush=True)
        (tmp / "list.txt").write_text("".join(f"file 'seg{i:03}.mov'\n" for i in range(len(cut["clips"]))))
        inp = ["-f", "concat", "-i", "list.txt"]
        blips = np.zeros((int(total * 48000) + 96000, 2), np.float32)
        parts, env, prev, t0 = [[0, cut["bgm"], {}]] if cut.get("bgm") else [], [], 0, 0
        for c in cut["clips"]:
            if c.get("bgm"):
                parts.append([t0, c["bgm"], c])
            for at, name in c.get("sfx", []):
                with wave.open(str(SFX / f"{name}.wav")) as f:
                    x = np.frombuffer(f.readframes(f.getnframes()), np.int16).reshape(-1, 2) / 32768
                k = int((t0 + at) * 48000)
                blips[k:k + len(x)] += x[:len(blips) - k]
            level = c.get("music", cut.get("bgm_gain", .35))
            if abs(level - prev) > .001:
                env.append(f"{level - prev:.3f}*clip((t-{t0 - .2:.3f})/0.4,0,1)")  # 0.4 s ramp, so music ducks under speech without a jump
            prev = level
            t0 += length(cut, c)
        with wave.open(str(tmp / "sfx.wav"), "wb") as f:
            f.setnchannels(2); f.setsampwidth(2); f.setframerate(48000); f.writeframes((np.clip(blips, -1, 1) * 32767).astype(np.int16).tobytes())
        # ffmpeg gives up on one long sum (an 11-minute film has 200 level changes), so add them up in groups
        env = "+".join(f"({'+'.join(env[n:n + 50])})" for n in range(0, len(env), 50)) or "0"
        if parts:
            fc, used = "", {}
            for n, (a, b, c) in enumerate(parts):
                sec, off = (parts[n + 1][0] if n + 1 < len(parts) else total) - a, c.get("bgm_in", used.get(b, 0))
                used[b] = off + sec
                if sec <= 0:
                    sec = .01
                slow = min(2, sec / 2)  # same in web/js/ops.js fade()
                up = slow if c.get("bgm_fade_in") else .2
                gone, down = (sec - slow, slow) if c.get("bgm_fade_out") and n + 1 < len(parts) else (sec, .6)
                inp += ["-stream_loop", -1, "-i", Path(b).expanduser().resolve()]
                fc += f"[{n + 1}:a]atrim={off:.3f}:{off + sec + .6:.3f},asetpts=PTS-STARTPTS,afade=in:d={up:.3f},afade=out:st={gone:.3f}:d={down:.3f},adelay={int(a * 1000)}:all=1[b{n}];"
            # amix sometimes emits frames without a timestamp; asetpts restores it, else the level envelope is NaN = silent music;
            # asetnsamples because the level is set once per frame, and amix frames can last a second
            fc += "".join(f"[b{n}]" for n in range(len(parts))) + f"amix=inputs={len(parts)}:duration=longest:normalize=0,asetpts=N/SR/TB,asetnsamples=n=1024,volume='{env}':eval=frame,afade=out:st={max(0, total - 2):.2f}:d=2[m];[0:a][m][{len(parts) + 1}:a]amix=inputs=3:duration=first:normalize=0[a]"
            inp += ["-i", "sfx.wav"]
        else:
            fc = "[0:a]anull[a]"
        ff(*inp, "-filter_complex", fc, "-map", "[a]", "-t", f"{total:.3f}", "-c:a", "pcm_f32le", "-ar", 48000, "mix.wav", cwd=tmp)
        # one gain for the whole film: ffmpeg's one-pass loudnorm sometimes ducks everything to silence for a second
        log = subprocess.run([FF, "-hide_banner", "-nostdin", "-i", "mix.wav", "-af", "ebur128", "-f", "null", "-"], cwd=tmp, capture_output=True, text=True).stderr
        gain = min(20, -14 - float(re.findall(r"I: +(-?[\d.]+) LUFS", log)[-1]))
        ff("-f", "concat", "-i", "list.txt", "-i", "mix.wav", "-map", "0:v", "-map", "1:a", "-c:v", "copy",
           # stamp frames by number: joining adds a fraction of a frame per cut, and after 100 cuts the picture lagged the voice by 80 ms
           "-bsf:v", f"setts=pts=round(N/{fps}/TB):dts=round(N/{fps}/TB):duration=round(1/{fps}/TB)", "-af", f"volume={gain:.2f}dB,alimiter=limit=0.84:level=0:attack=5:release=60,aresample=48000",
           "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out, cwd=tmp)
    trim()
    print(f"{out}  {total:.1f}s  {out.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    make(json.loads(Path(sys.argv[1]).read_text()))
