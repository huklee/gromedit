"""A short example of every style on the "Create" page: web/data/plans/<plan>.mp4 and .jpg

usage: .venv/bin/python -m gromedit.plans [plan ...]     (once; again only to change an example)
Cuts are taken from films made before (out/samples/<id>.json).
"""
import json, subprocess, sys
from pathlib import Path
from . import render
from .paths import ROOT

OUT, WORK = ROOT / "web/data/plans", ROOT / "out/plans"


def film(id, picks, sec=None, **k):
    """Some cuts of a finished film; sec: at most this long each."""
    d = json.loads((ROOT / f"out/samples/{id}.json").read_text()); clips = [dict(d["clips"][n]) for n in picks]
    for c in clips:
        c["out"] = min(c["out"], c["in"] + sec) if sec else c["out"]
    return {**d, "clips": clips, **k}


def talk():
    d = film("11", [1, 8, 9]); d["clips"][0]["bgm"] = str(ROOT / "out/music/cc/waltz.m4a")
    return {**d, "title": "", "subtitle": ""}


def rough():
    d = film("01", [1, 2, 7], 4, title="", subtitle="")
    for n, (c, name) in enumerate(zip(d["clips"], ("사마리텐", "센강", "소나기")), 1):
        c.update(caption="", tag=f"{n:02}_{name}.mp4")
    return d


# plan: (cut list, second of the thumbnail)
PLANS = {
    "ours": (lambda: film("30", [0, 2, 5, 7, 8, 15, 18, 21]), 13.0),
    "story": (lambda: film("01", [0, 1, 2, 7, 10], 2.8), 4.2),
    "montage": (lambda: film("02", range(14)), 1.0),
    "talk": (talk, 2.4),
    "motion": (lambda: film("05", [0, 1, 2, 6, 7, 8]), 2.2),
    "rough": (rough, 5.5),
}

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for id in sys.argv[1:] or PLANS:
        cut, at = PLANS[id]; big = WORK / f"{id}.mp4"
        render.make({**cut(), "output": str(big)})
        ff = lambda *a: subprocess.run([render.FF, "-v", "error", "-nostdin", "-y", *map(str, a)], check=True)
        ff("-i", big, "-vf", "scale=854:480", "-c:v", "libx264", "-crf", 25, "-preset", "slow", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", OUT / f"{id}.mp4")
        ff("-ss", at, "-i", big, "-frames:v", 1, "-vf", "scale=640:360", "-q:v", 4, OUT / f"{id}.jpg")
        big.unlink()
