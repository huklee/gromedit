"""A song of the user's own joins the music list. usage: .venv/bin/python -m tests.test_music"""
import json, subprocess, tempfile
from pathlib import Path
from gromedit import bgm, library
from gromedit.paths import FF

with tempfile.TemporaryDirectory() as d:
    d = Path(d); bgm.OUT, bgm.MINE = d / "cc", d / "mine.json"; library.DATA, library.MEDIA, library.PRIVATE = d, d / "media", d / "private.json"
    make = lambda name, src: subprocess.run([FF, "-v", "error", "-f", "lavfi", "-i", src, "-t", "3", str(d / name)], check=True)
    make("quiet.mp3", "sine=440,volume=0.05"); make("two.wav", "sine=880"); make("silent.wav", "anullsrc"); (d / "broken.mp3").write_text("not a song")
    (d / "library.json").write_text(json.dumps({"items": [{"id": "a"}], "music": [], "sfx": ["pop"]})); (d / "private.json").write_text(json.dumps({"files": {"a": "/a.mp4"}, "music": {}}))
    library.add(d / "quiet.mp3", "한강 & \"밤\""); library.add(d / "two.wav", "Two"); library.add(d / "quiet.mp3", "한강")
    lib, private = (json.loads((d / f).read_text()) for f in ("library.json", "private.json"))
    assert [(m["name"], m["mine"]) for m in lib["music"]] == [("한강", True), ("Two", True)], lib  # the same file again only changes its title
    assert lib["items"] == [{"id": "a"}] and lib["sfx"] == ["pop"] and private["files"] == {"a": "/a.mp4"}
    for m in lib["music"]:
        assert Path(private["music"][m["key"]]).exists() and (d / f"media/music/{m['key']}.m4a").exists()
    log = subprocess.run([FF, "-hide_banner", "-i", private["music"][lib["music"][0]["key"]], "-af", "ebur128", "-f", "null", "-"], capture_output=True, text=True).stderr
    assert abs(float(log.split("I: ")[-1].split()[0]) + 16) < 1.5, log[-300:]  # as loud as the other tracks
    for bad in ("silent.wav", "broken.mp3"):
        try:
            library.add(d / bad, bad)
        except Exception:
            continue
        raise AssertionError(bad)
    assert len(bgm.mine()) == 2 and not list(d.glob("*.level.m4a")) and set(bgm.TRACKS) < set(bgm.tracks())
assert set(bgm.TRACKS) <= set(bgm.KIND)  # every track can be found in a group
print("ok")
