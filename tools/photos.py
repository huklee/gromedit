"""Photo timing: every photo stays 1 s, the last photo of a group 1.5 s. A photo on its own is the last of its group.
usage (in the repo root): .venv/bin/python tools/photos.py <id>   (the title screen and moving cuts are left alone)"""
import re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from gromedit import project

STEP, LAST = 1, 1.5


def group(path):
    """Panel steps are named <name>_g03_1.jpg, _2.jpg ...; anything else stands alone."""
    m = re.fullmatch(r"(.+_g\d+)_\d+", Path(path).stem)
    return m and m[1]


def timed(cuts):
    """[(path, is title)] -> seconds for each cut, None where the rule does not apply."""
    photo = [not title and Path(p).suffix.lower() in (".jpg", ".jpeg", ".png") for p, title in cuts]
    keys = [group(p) for p, _ in cuts] + [None]
    return [None if not ok else STEP if keys[i] and keys[i] == keys[i + 1] else LAST for i, ok in enumerate(photo)]


if __name__ == "__main__":
    assert timed([("t.jpg", True), ("a_g01_1.jpg", False), ("a_g01_2.jpg", False), ("a_w1.jpg", False), ("v.mp4", False), ("a_g02_1.jpg", False)]) == [None, 1, 1.5, 1.5, None, 1.5]
    d = project.load(sys.argv[1]); n = 0
    paths = [c["path"] for c in project.resolve(d)["clips"]]
    for c, sec in zip(d["clips"], timed([(p, bool(c.get("title"))) for p, c in zip(paths, d["clips"])])):
        old = c["out"] - c["in"]
        if sec is None or (abs(old - sec) < .001 and c.get("speed", 1) == 1):
            continue
        c["out"] = c["in"] + sec; c.pop("speed", None); n += 1
        if len(c.get("narr", [])) > 1:
            print(c["id"], "has", len(c["narr"]), "captions in", sec, "s: shorten by hand")
        for line in c.get("narr", []):
            line[1] = sec if abs(line[1] - old) < .001 else min(line[1], sec)
        c["narr"] = [x for x in c.get("narr", []) if x[0] < x[1]]
    if n:
        project.save(d, "Photo timing: 1 s each, last one 1.5 s", "claude")
    print(n, "cuts changed")
