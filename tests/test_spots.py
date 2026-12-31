import json, tempfile
from pathlib import Path
from PIL import Image
from gromedit import spots

page = lambda licence, w=3000, h=2000, by="<a href='x'>Kim &amp; Lee</a>": {"imageinfo": [dict(width=w, height=h, descriptionurl="page", thumburl="thumb", extmetadata=dict(Artist=dict(value=by), LicenseShortName=dict(value=licence)))]}
assert spots.usable(page("CC BY 2.0")) == ("Kim & Lee", "CC BY 2.0", "page", "thumb")
assert all(spots.usable(page(x)) for x in ("CC0", "Public domain", "CC BY 4.0", "CC BY 3.0 us"))
assert not any(spots.usable(page(x)) for x in ("CC BY-SA 4.0", "CC BY-NC 2.0", "CC BY-ND 2.0", "GFDL", ""))
assert not spots.usable(page("CC0", 1000, 700)) and not spots.usable(page("CC0", 2000, 3000)) and not spots.usable(page("CC BY 2.0", by="")) and not spots.usable({})

with tempfile.TemporaryDirectory() as tmp:
    spots.DIR = Path(tmp)
    (spots.DIR / "7.json").write_text(json.dumps({"1": ["Kim", "CC BY 2.0", "page"], "2": ["Lee", "CC0", "page"]}))
    Image.new("RGB", (400, 900)).save(spots.DIR / "own.png")
    assert Image.open(spots.take("7", "2", str(spots.DIR / "own.png"))).size == (1440, 960)
    a, b, c = spots.zooms("7", "town", [("A", 51.5, 0, (51.5, 0, 5000)), ("B", 51.5, .1, None), ("C", 51.6, .1, None)], more={3: []}, secs={2: 5})
assert a["photo"][0][1:] == ("사진: Kim, CC BY 2.0, Wikimedia Commons", 0) and len(a["stops"]) == 1
assert b["photo"][0][1] == "" and b["sec"] == 5 and [s[4] for s in b["stops"]] == ["l", "l"] and 10300 < b["views"][0][3] < 10500  # our own photo replaced a credited one
assert c["photo"] == [] and c["stops"][0][4] == "b"
print("ok")
