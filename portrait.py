"""Portrait phone clips -> 16:9 SDR working copies the rest of the pipeline can use as they are. Originals are only read.
A clip stands in a 3:4 window on its own blurred copy, or fills the frame ("wide", good for views and food).

usage: .venv/bin/python portrait.py "<original folder>" "<new folder>"
frame.json in the original folder (optional): {"file name": ["wide" or "window", 0.5]}  (0 = top of the picture, 1 = bottom)"""
import json, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import imageio_ffmpeg

FF = imageio_ffmpeg.get_ffmpeg_exe()
SDR = "zscale=t=linear:npl=350,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv,"


def graph(w, h, hdr, kind="window", y=.5):
    pre = f"[0:v]fps=30,{SDR if hdr else ''}format=yuv420p,setsar=1"
    if kind == "wide" or w >= h * 1.5:
        return f"{pre},scale=1920:1080:force_original_aspect_ratio=increase:flags=lanczos,crop=1920:1080:(iw-ow)/2:(ih-oh)*{y}[v]"
    return (f"{pre},split[a][b];[a]scale=192:108:force_original_aspect_ratio=increase,crop=192:108,gblur=sigma=5,eq=brightness=-0.12:saturation=0.9,scale=1920:1080:flags=bicubic[bg];"
            f"[b]scale=810:1080:force_original_aspect_ratio=increase:flags=lanczos,crop=810:1080:0:(ih-oh)*{y},pad=iw+12:ih:6:0:white[fg];[bg][fg]overlay=(W-w)/2:0,format=yuv420p[v]")


def one(src, out, frame):
    log = subprocess.run([FF, "-hide_banner", "-i", str(src)], capture_output=True).stderr.decode("utf8", "replace")
    w, h = map(int, re.search(r"Video: .*?, (\d{2,5})x(\d{2,5})", log).groups())
    if re.search(r"rotation of -?90", log):
        w, h = h, w
    tmp = out.with_suffix(".tmp.mp4")
    subprocess.run([FF, "-v", "error", "-nostdin", "-y", "-i", str(src), "-filter_complex", graph(w, h, "arib-std-b67" in log or "smpte2084" in log, *frame), "-map", "[v]", "-map", "0:a:0?", "-map_metadata", "-1",
                    "-c:v", "h264_videotoolbox", "-b:v", "12M", "-bf", "0", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", str(tmp)], check=True)
    tmp.rename(out)


if __name__ == "__main__":
    assert "crop=810" in graph(1080, 1920, True) and "crop=1920:1080" in graph(1080, 1920, True, "wide", .4) and "crop=1920:1080" in graph(1920, 1080, False)
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    frames = json.loads((src / "frame.json").read_text()) if (src / "frame.json").exists() else {}
    dst.mkdir(parents=True, exist_ok=True)
    todo = [p for p in sorted(src.glob("*.mp4")) if not (dst / p.name).exists()]
    with ThreadPoolExecutor(3) as ex:
        list(ex.map(lambda p: one(p, dst / p.name, frames.get(p.name, [])), todo))
    print(len(todo), "made")
