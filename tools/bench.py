"""How long each part of making and showing a video takes, so a change can be compared with the baseline.
usage: .venv/bin/python tools/bench.py [--save baseline] [--repeat 3] [--only encode,film,web,start,feature,memory]
         .venv/bin/python tools/bench.py --only whole --repeat 1 [--save baseline]   two real films, about 5 minutes
  out/bench/cuts.json     the cuts measured, chosen once from projects/ and then kept, so every run measures the same thing
  out/bench/<name>.json   results of --save <name> (with --only, the other parts keep their old values); a later run prints its difference from baseline.json
Every number is the median of the repeats. Variants take turns inside a repeat, so a warm Mac slows all of them alike.
Uses its own render cache and its own server on a spare port: finished videos, edits and out/cache are not touched."""
import argparse, collections, contextlib, json, os, resource, shutil, statistics, subprocess, sys, tempfile, threading, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
T0 = time.perf_counter()
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from gromedit import project, render
BENCH = ROOT / "out/bench"; FF, HW = render.FF, ["-hwaccel", "videotoolbox"]
WANT = {"plain": 3, "subs": 3, "speed": 2, "freeze": 2, "photo": 2, "stab": 1}
real, got = render.ff, collections.defaultdict(list)  # name -> [value of each repeat]
is_photo = lambda c: Path(c["path"]).suffix.lower() in render.PHOTO


def kind(c):
    return "photo" if is_photo(c) else "freeze" if c.get("freeze") else "stab" if c.get("stabilize") else "speed" if c.get("speed", 1) != 1 else "subs" if c.get("subs") else "plain"


def fixture():
    f = BENCH / "cuts.json"
    if not f.exists():
        left, clips, cut = dict(WANT), [], None
        for id in ("24", "28", "25"):
            cut = project.resolve(project.load(id))
            for c in cut["clips"][3::5]:  # spread over the film, not only its opening
                if left[kind(c)] and 1 <= render.length(cut, c) <= 5:
                    left[kind(c)] -= 1; clips.append(c)
        bgm = next(c["bgm"] for c in cut["clips"] if c.get("bgm"))
        project.write(f, {**cut, "clips": [{**clips[0], "bgm": bgm}, *clips[1:]]})
    cut = json.loads(f.read_text())
    if gone := [c["path"] for c in cut["clips"] if not Path(c["path"]).exists()]:
        sys.exit(f"source files moved: {gone}\ndelete {f} to choose new cuts (and measure the baseline again)")
    return cut


def cpu():
    r = resource.getrusage(resource.RUSAGE_CHILDREN)
    return r.ru_utime + r.ru_stime


def timed(name, f):
    c, t = cpu(), time.perf_counter()
    out = f()
    got[name].append(time.perf_counter() - t); got[name + " [cpu]"].append(cpu() - c)
    return out


def run(args, cwd):
    subprocess.run([FF, "-hide_banner", "-nostdin", "-v", "error", "-y", *map(str, args)], cwd=cwd, check=True)


def hw(a):  # the same command, decoding on the media engine. Pictures have nothing to decode there
    n = a.index("-ss") if "-ss" in a and "-loop" not in a else None
    return a if n is None else [*a[:n], *HW, *a[n:]]


def encode(cut, tmp):
    """The stages of one cut. filters and encoder are differences: each command does one stage more than the one before."""
    cuts, cmd = list(enumerate(cut["clips"])), {}
    def keep(*a, cwd):
        cmd.setdefault(int(str(a[-1])[3:6]), list(a)) if str(a[-1]).startswith("seg") else None
        real(*a, cwd=cwd)
    render.ff = keep
    def whole():
        for i, c in cuts:
            t = time.perf_counter(); render.segment(cut, c, i, tmp); got[f"kind.{kind(c)}, per second of film"].append((time.perf_counter() - t) / render.length(cut, c))
    timed("cut.all steps, one at a time", whole)
    render.ff = real
    video = {i: a for i, a in cmd.items() if "-loop" not in a}
    def stage(name, change, which=cmd):
        timed(name, lambda: [run(change(list(a)), tmp) for a in which.values()])
    null = ["-f", "null", "-"]
    seek = lambda a: a[a.index("-ss"):a.index("-map")]
    picture = lambda a: [*a[:a.index("-map")], "-map", "0:v:0", "-vf", a[a.index("-vf") + 1], *null]
    stage("cut.decode, cpu (now)", lambda a: [*seek(a), "-map", "0:v:0", *null], video)
    stage("cut.decode, hardware", lambda a: [*HW, *seek(a), "-map", "0:v:0", *null], video)
    stage("cut.decode+filters", picture, video)
    stage("cut.decode+filters+encode", lambda a: a, video)
    stage("cut.same, hardware decode", hw, video)
    # decode, scale and encode without leaving the media engine: what a GPU engine could reach at best, still without captions
    stage("cut.gpu only, no captions", lambda a: [*HW, "-hwaccel_output_format", "videotoolbox_vld", *seek(a), "-map", "0:v:0", "-an", "-vf", "scale_vt=w=1920:h=1080", "-c:v", "h264_videotoolbox", "-b:v", "6M", "gpu.mov"], video)
    def probe():
        for _, c in cuts:
            if not is_photo(c) and not c.get("freeze"):
                subprocess.run([FF, "-hide_banner", "-i", c["path"]], capture_output=True)
    timed("cut.asking each file for sound", probe)
    if "same picture" not in got:  # frames before encoding: 1.0 = hardware decoding changes nothing
        worst = 1
        for a in video.values():
            log = subprocess.run([FF, "-hide_banner", "-nostdin", *map(str, seek(a)), *HW, *map(str, seek(a)), "-lavfi", "[0:v]format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]ssim", "-f", "null", "-"], cwd=tmp, capture_output=True, text=True).stderr
            worst = min(worst, float(log.rsplit("All:", 1)[1].split()[0]))
        got["same picture"].append(worst)


def film(cut, tmp):
    """What a person waits for after pressing export."""
    fast = lambda *a, cwd: real(*(hw(list(a)) if str(a[-1]).startswith("seg") else a), cwd=cwd)
    for name, f, workers in (("now", real, 3), ("hardware decode", fast, 3), ("5 cuts at once", real, 5)):
        render.ff, render.CACHE, render.ThreadPoolExecutor = f, tmp / f"cache-{name}", lambda _, n=workers: ThreadPoolExecutor(n)
        shutil.rmtree(render.CACHE, ignore_errors=True)
        film = {**cut, "output": str(tmp / "film.mp4")}
        with open(os.devnull, "w") as quiet:
            old, sys.stdout = sys.stdout, quiet
            try:
                own = time.process_time()
                timed(f"film.first render, {name}", lambda: render.make(film))
                if name == "now":
                    got["film.python's own work in the first render"].append(time.process_time() - own)  # all another language could save
                    timed("film.nothing changed (join and sound only)", lambda: render.make(film))
                    one = [dict(c) for c in cut["clips"]]; one[1]["gamma"] = 1.1
                    timed("film.one cut changed", lambda: render.make({**film, "clips": one}))
            finally:
                sys.stdout = old
    render.ff, render.ThreadPoolExecutor = real, ThreadPoolExecutor


def peak(name, args, cwd):
    """Run one program; keep its time and the most memory it held."""
    t = time.perf_counter(); p = subprocess.Popen([*map(str, args)], cwd=cwd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    _, code, use = os.wait4(p.pid, 0); p.returncode = code
    if code:
        sys.exit(f"{name} failed: {args}")
    got[f"memory.{name} [MB]"].append(use.ru_maxrss / 1e6)
    return time.perf_counter() - t


def feature(cut, tmp):
    """The same three seconds with one feature at a time, so the difference from 'nothing' is what the feature costs."""
    lib = {i["id"]: i for i in json.loads((ROOT / "web/data/library.json").read_text())["items"]}
    long = {p: lib[i]["seconds"] for i, p in json.loads(project.LIB.read_text())["files"].items() if i in lib}
    plain = next(c for c in cut["clips"] if kind(c) == "plain" and long[c["path"]] >= c["in"] + 7)
    a = plain["in"]; base = {"path": plain["path"], "in": a, "out": a + 3}; photo = next(c["path"] for c in cut["clips"] if is_photo(c))
    shaky = next(c for c in cut["clips"] if c.get("stabilize")); shaky = {"path": shaky["path"], "in": shaky["in"], "out": min(shaky["in"] + 3, long[shaky["path"]])}
    one = {"nothing": {}, "speech captions and voice lift": {"subs": [[a + n, a + n + 1, "말 자막 한 줄"] for n in range(3)]}, "narration captions": {"narr": [[0, 3, "풍경 설명 한 줄"]]}, "title": {"title": "제목", "subtitle": "작은 제목"},
           "corner labels": {"tag": "1일차 | 항구", "hud": "나이: 8세"}, "big caption": {"pop": "큰 자막"}, "note caption": {"note": "속마음"}, "slow zoom": {"push": .06}, "zoom in": {"zoom": 1.4}, "brightness": {"gamma": 1.4},
           "double speed": {"out": a + 6, "speed": 2}, "frozen frame": {"freeze": True}, "photo": {"path": photo, "in": 0, "out": 3, "push": .06}, "shaky clip, not stabilised": shaky, "stabilised": {**shaky, "stabilize": True}}
    def ff(*args, cwd):
        t = peak(f"ffmpeg, {name}", [FF, "-hide_banner", "-nostdin", "-v", "error", "-y", *args], cwd)
        if name == "stabilised":
            got["feature.stabilised: " + ("measuring the shake" if "vidstabdetect" in " ".join(map(str, args)) else "correcting and encoding") + ", per second"].append(t / (shaky["out"] - shaky["in"]))
    run(["-ss", a, "-t", 6, "-i", plain["path"], "-f", "null", "-"], tmp)  # the first reading of a file is slower
    render.ff = ff
    for name, more in one.items():
        c = {**base, **more}; t = time.perf_counter()
        render.segment({**cut, "clips": [base, c, base]}, c, 1, tmp)
        got[f"feature.{name}, per second"].append((time.perf_counter() - t) / render.length(cut, c))
    render.ff = real
    # ways to stabilise faster: how long measuring takes, and how close the result is to today's (1.0 = the same picture)
    source, sec = ["-ss", shaky["in"], "-t", shaky["out"] - shaky["in"], "-i", shaky["path"]], shaky["out"] - shaky["in"]
    ways = {"now": ("", ""), "30 frames a second": ("fps=30,", ""), "coarser search": ("", ":stepsize=12"), "fewer points": ("", ":accuracy=6"), "30 frames, fewer points": ("fps=30,", ":accuracy=6")}
    for way, (pre, more) in ways.items():
        t = time.perf_counter(); run([*source, "-an", "-vf", f"{pre}vidstabdetect=result=w.trf{more}", "-f", "null", "-"], tmp)
        got[f"stab.measuring, {way}, per second"].append((time.perf_counter() - t) / sec)
        if f"stab.likeness, {way}" not in got:
            run([*source, "-an", "-vf", f"{pre}vidstabtransform=input=w.trf:smoothing=20:zoom=3,fps=30", "-c:v", "h264_videotoolbox", "-b:v", "14M", f"{'way' if way != 'now' else 'today'}.mov"], tmp)
            log = subprocess.run([FF, "-hide_banner", "-nostdin", "-i", "today.mov", "-i", "today.mov" if way == "now" else "way.mov", "-lavfi", "ssim", "-f", "null", "-"], cwd=tmp, capture_output=True, text=True).stderr
            got[f"stab.likeness, {way}"].append(float(log.rsplit("All:", 1)[1].split()[0]))


def tree(pid):
    """Memory of a program and everything it started, now. Shared pages count twice, so this is a little high."""
    rows = [list(map(int, l.split())) for l in subprocess.run(["ps", "-axo", "pid=,ppid=,rss="], capture_output=True, text=True).stdout.splitlines()]
    family = {pid}
    for _ in range(4):
        family |= {p for p, up, _ in rows if up in family}
    return sum(r for p, _, r in rows if p in family) / 1e3


def highest(pid, f):
    """The most memory a program and its children held while f ran."""
    stop, top = threading.Event(), [0]
    def watch():
        while not stop.is_set():
            top[0] = max(top[0], tree(pid)); stop.wait(.1)
    w = threading.Thread(target=watch); w.start()
    try: f()
    finally: stop.set(); w.join()
    return top[0]


CODE = "import sys,json;from gromedit import render;from pathlib import Path;from concurrent.futures import ThreadPoolExecutor as T;render.CACHE=Path(sys.argv[2]);render.ThreadPoolExecutor=lambda _:T(int(sys.argv[3]));render.make(json.load(open(sys.argv[1])))"


def export(name, cut, n, tmp):
    """Render from nothing with n cuts at a time, in a cache of its own. Keeps the time and the memory of all programs together."""
    d = Path(tempfile.mkdtemp(dir=tmp)); (d / "cut.json").write_text(json.dumps({**cut, "output": str(d / "film.mp4")}))
    t = time.perf_counter(); p = subprocess.Popen([sys.executable, "-c", CODE, d / "cut.json", d / "cache", str(n)], cwd=ROOT, stdout=subprocess.DEVNULL)
    got[f"memory.{name}, all programs [MB]"].append(highest(p.pid, p.wait)); got[f"film.{name}"].append(time.perf_counter() - t)
    if p.returncode:
        sys.exit(f"{name} failed")
    shutil.rmtree(d)


def whole(cut, tmp):
    """Two real films from nothing, as they were when first measured. Takes minutes, so only with --only whole."""
    for id in ("28", "24"):
        f = BENCH / f"film-{id}.json"
        if not f.exists():
            project.write(f, project.resolve(project.load(id)))
        for n in (3, 5):
            export(f"real film {id}, {n} at once", json.loads(f.read_text()), n, tmp)


def memory(cut, tmp):
    for name, args in {"python with the render code": [sys.executable, "-c", "from gromedit import render, project"], "node, empty": ["node", "-e", "0"], **({"rust, empty": [BENCH / "spawn-rs", "/usr/bin/true"]} if (BENCH / "spawn-rs").exists() else {})}.items():
        peak(name, args, ROOT)
    steady = {**cut, "clips": [c for c in cut["clips"] if not c.get("stabilize")]}
    for name, film, n in (("whole render", cut, 3), ("render without stabilising", steady, 3), ("render without stabilising, 5 at once", steady, 5)):
        export(name, film, n, tmp)
    with server() as (s, get):
        got["memory.server, waiting [MB]"].append(tree(s.pid))
        names = pieces_of(cut)
        def fetch():
            with ThreadPoolExecutor(3) as ex:
                list(ex.map(lambda n: get(f"piece/{n}s.mp4"), names))
        got["memory.server making phone pieces, all programs [MB]"].append(highest(s.pid, fetch))


@contextlib.contextmanager
def server():
    port = 58497
    s = subprocess.Popen(["node", "server/index.mjs"], cwd=ROOT, env={**os.environ, "PORT": str(port)}, stdout=subprocess.PIPE)
    try:
        if b"http" not in s.stdout.readline():
            sys.exit("the server for the benchmark did not start")
        yield s, lambda path, **h: urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/{path}", headers=h)).read()
    finally:
        s.terminate(); s.wait()


def pieces_of(cut):
    ids = {p: i for i, p in json.loads(project.LIB.read_text())["files"].items()}
    lib = {i["id"]: i for i in json.loads((ROOT / "web/data/library.json").read_text())["items"]}
    return [f"{lib[ids[c['path']]]['v']}.{int(c['in'] * 3)}-{int(c['out'] * 3) + 2}" for c in cut["clips"] if not is_photo(c) and not c.get("freeze")]


def web(cut, tmp):
    """Waiting for the pieces of the preview, as player.js asks for them."""
    names, size = pieces_of(cut), {}
    with server() as (_, get):
        get(f"piece/{names[0]}.mp4")  # the first request also looks up ffmpeg
        def pieces(end):
            with ThreadPoolExecutor(3) as ex:
                for n, b in zip(names, ex.map(lambda n: get(f"piece/{n}{end}.mp4"), names)):
                    size[n + end] = len(b)
        timed("web.phone pieces (now: made at every request)", lambda: pieces("s"))
        timed("web.computer pieces (now: cut at every request)", lambda: pieces(""))
        t = time.perf_counter()
        with ThreadPoolExecutor(3) as ex:  # the same number of bytes, from a file that is already there
            list(ex.map(lambda n: get(f"data/media/{n.split('.')[0]}.mp4", Range=f"bytes=0-{size[n + 's'] - 1}"), names))
        got["web.phone pieces, if they were stored"].append(time.perf_counter() - t)


NODE = "const {spawnSync}=require('child_process');for(let i=0;i<20;i++)spawnSync(process.argv[1],['-version'])"
RUST = 'fn main(){let f=std::env::args().nth(1).unwrap();for _ in 0..20{std::process::Command::new(&f).arg("-version").output().unwrap();}}'


def start(cut, tmp):
    """The part a change of language can win: starting up, and starting ffmpeg 20 times."""
    py = [sys.executable, "-c", "import subprocess,sys\nfor _ in range(20): subprocess.run([sys.argv[1],'-version'],capture_output=True)"]
    langs = {"python": ([sys.executable, "-c", "from gromedit import render, project"], py), "node": (["node", "-e", "0"], ["node", "-e", NODE])}
    rustc = shutil.which("rustc") or shutil.which(str(Path.home() / ".cargo/bin/rustc"))
    if rustc:
        exe = BENCH / "spawn-rs"
        if not exe.exists():
            (tmp / "s.rs").write_text(RUST); subprocess.run([rustc, "-O", "-o", exe, tmp / "s.rs"], check=True); subprocess.run([exe, FF], check=True)  # macOS checks a new program once
        langs["rust"] = (None, [exe])
    for name, (empty, spawn) in langs.items():
        if empty:
            timed(f"start.{name} starts", lambda: subprocess.run(empty, cwd=ROOT, check=True))
        timed(f"start.{name} runs ffmpeg 20 times", lambda: subprocess.run([*spawn, FF], check=True))


def main():
    o = argparse.ArgumentParser(); o.add_argument("--save"); o.add_argument("--repeat", type=int, default=3); o.add_argument("--only", default="encode,film,web,start,feature,memory")
    o = o.parse_args()
    if subprocess.run(["pgrep", "-f", "gromedit.project render"], capture_output=True).stdout:
        sys.exit("a video is being made: measure when it is finished")
    BENCH.mkdir(parents=True, exist_ok=True); render.bold_font()
    cut = fixture(); seconds = sum(render.length(cut, c) for c in cut["clips"]); load = os.getloadavg()[0]
    print(f"{len(cut['clips'])} cuts, {seconds:.1f} s of film: {dict(collections.Counter(map(kind, cut['clips'])))}; load before {load:.1f}")
    for n in range(o.repeat):
        for part in o.only.split(","):
            with tempfile.TemporaryDirectory(dir=BENCH) as t:
                {"encode": encode, "film": film, "web": web, "start": start, "feature": feature, "memory": memory, "whole": whole}[part](cut, Path(t))
        print(f"repeat {n + 1}/{o.repeat} done after {time.perf_counter() - T0:.0f} s", flush=True)
    now = {k: [round(statistics.median(v), 4), round(min(v), 4), round(max(v), 4)] for k, v in got.items()}
    f = BENCH / "baseline.json"
    base = json.loads(f.read_text())["results"] if f.exists() else {}
    print(f"\n{'seconds, or MB of memory':60}{'median':>8}{'min':>8}{'max':>8}{'cpu':>8}{'baseline':>10}")
    for k, (m, a, b) in now.items():
        if not k.endswith("[cpu]"):
            c, w = now.get(k + " [cpu]"), base.get(k)
            print(f"{k:60}{m:8.3f}{a:8.3f}{b:8.3f}{c[0] if c else 0:8.2f}" + (f"{(m / w[0] - 1) * 100:+9.0f}%" if w and w[0] else ""))
    if o.save:
        f = BENCH / f"{o.save}.json"; old = json.loads(f.read_text())["results"] if f.exists() else {}
        project.write(f, {"at": time.strftime("%Y-%m-%dT%H:%M:%S"), "load": load, "film": seconds, "repeat": o.repeat, "ffmpeg": FF.rsplit("/", 1)[-1], "results": {**old, **now}})


if __name__ == "__main__":
    main()
