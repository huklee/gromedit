"""Download the background tracks and level them to -16 LUFS.
usage: .venv/bin/python -m gromedit.bgm   -> out/music/cc/<key>.m4a
TRACKS: Kevin MacLeod (incompetech.com), CC BY 4.0. GONGU: 공유마당 (gongu.copyright.or.kr), CC BY or donated for free use.
POP: songs with vocals from the Internet Archive (archive.org), CC BY.
Credit them wherever a video is published."""
import hashlib, json, re, subprocess, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from .paths import FF, ROOT

OUT = ROOT / "out/music/cc"
MINE = ROOT / "out/music/mine.json"  # {key: title} of the songs uploaded on the Music page, the newest first
URL = "https://incompetech.com/music/royalty-free/mp3-royaltyfree/"
TRACKS = {
    "stroll": "Suave Standpipe", "waltz": "Valse Gymnopedie", "satie": "Gymnopedie No. 1", "bossa": "Bossa Antigua", "sneaky": "Sneaky Snitch",
    "carefree": "Carefree", "parade": "Monkeys Spinning Monkeys", "fairy": "Enchanted Valley", "hero": "Call to Adventure", "elevator": "Local Forecast - Elevator", "dream": "Dreamy Flashback",
    "riley": "Life of Riley", "duck": "Fluffing a Duck", "cafe": "Study And Relax", "forest": "Somewhere Sunny (ver 2)",
    "city": "George Street Shuffle", "quirky": "Quirky Dog", "tearoots": "Tea Roots", "shenyang": "Shenyang", "flute": "Nu Flute", "think": "Investigations",
}

# key: (work number on 공유마당, title). boat..arirang are folk songs recorded by 한국저작권위원회; youth is a 1930s hit remade by 오주형
GONGU = {
    "boat": (13263054, "뱃노래"), "boatfast": (13263058, "자진뱃노래"), "farmer": (13159030, "행복한 농부 (스윙)"), "jindo": (13263062, "진도아리랑 (피아노)"),
    "ganggang": (13263021, "강강술래"), "taepyeong": (13263071, "태평가 (피아노)"), "arirang": (13262876, "아리랑 (해금, 끝부분)"),
    "youth": (13262705, "청춘계급 (일렉트로 스윙)"), "tongtong": (13333653, "통통 (가야금)"), "haegeum": (13110863, "해금과 피아노를 위한 강강술래"),
    # modern: synth pop, tropical, lo-fi, jazz hip-hop, gayageum EDM
    "getaway": (13366549, "Get Away"), "refresh": (13262854, "Refresh"), "lofi": (13366557, "Lo fi"), "jazzpop": (13300108, "여행"), "normal": (13243519, "Normal"), "southkorea": (13288291, "BLACK BOX - South Korea"), "diary": (13262830, "Daily Diary"), "sun": (13366521, "Sun"),
    "jazzhop": (13355265, "재즈힙합 도시적 음악"), "funk": (13366522, "Funk"), "sunrise": (13366546, "Sunrise"),
    # walking: funk, disco, bright pop; eating: soft bossa and a cute synth
    "summerfunk": (13048771, "Summer funky"), "breeze": (13073916, "바람이 불어오면"), "nostalgia": (13366551, "Nostalgia"), "disco": (13300072, "디스코"), "fine": (13366547, "Gonna Be Fine"), "sweetbossa": (13355221, "달콤한 보사노바"), "lovefight": (13366542, "Love Fight"),
}
TRACKS |= {k: title for k, (_, title) in GONGU.items()}

# key: (archive.org item, file, artist, title, license)
POP = {
    "perfect": ("jamendo-158415", "05-1341624-Josh Woodward-Perfect.mp3", "Josh Woodward", "Perfect", "CC BY 3.0"),
    "knock": ("jamendo-158415", "02-1341627-Josh Woodward-Knock.mp3", "Josh Woodward", "Knock", "CC BY 3.0"),
    "coast": ("EricaIRLDriveOutToTheCoast1", "Erica IRL- Drive out to the Coast 1.mp3", "Erica IRL", "Drive Out to the Coast", "CC BY 3.0"),
    "crazyglue": ("jamendo-112820", "04-959589-Josh Woodward-Crazy Glue.mp3", "Josh Woodward", "Crazy Glue", "CC BY 3.0"),
    "afterglow": ("The_Simple_Life_Part_2_1667-16369", "Josh_Woodward_-_21_-_Afterglow.mp3", "Josh Woodward", "Afterglow", "CC BY 4.0"),
    "noworries": ("NoWorries_20150413", "No Worries.mp3", "The First Class", "No Worries", "CC BY 3.0"),
    "stuckonyou": ("05ComeHomeBrandonliew", "03 Stuck On You_brandonliew.mp3", "Brandon Liew", "Stuck On You", "CC BY 3.0"),
    "sweetlove": ("jamendo-167867", "01-1442646-Finn Anderson-Your Sweet Love.mp3", "Finn Anderson", "Your Sweet Love", "CC BY 3.0"),
    "california": ("jamendo-135128", "01-1128212-Josh Woodward-California Lullabye.mp3", "Josh Woodward", "California Lullabye", "CC BY 3.0"),
    "seventeen": ("jamendo-149318", "01-1246469-Devon Elizabeth-17.mp3", "Devon Elizabeth", "17", "CC BY 3.0"),
    "followroad": ("jamendo-135128", "10-1128211-Josh Woodward-Follow the Road.mp3", "Josh Woodward", "Follow the Road", "CC BY 3.0"),
    "wannaknow": ("The_Simple_Life_Part_2_1667-16369", "Josh_Woodward_-_19_-_I_Wanna_Know.mp3", "Josh Woodward", "I Wanna Know", "CC BY 4.0"),
    "goodtogo": ("The_Simple_Life_Part_2_1667-16369", "Josh_Woodward_-_13_-_Good_to_Go.mp3", "Josh Woodward", "Good to Go", "CC BY 4.0"),
}
TRACKS |= {k: f"{title} ({artist})" for k, (_, _, artist, title, _) in POP.items()}

START = {"hero": 48, "fairy": 16, "flute": 1, "boat": 1.15, "boatfast": 3.51, "farmer": .74, "jindo": 5.39, "tongtong": .84, "haegeum": 47.02, "ganggang": 14.61, "youth": 9.31, "taepyeong": 25.01, "arirang": 66.48,
         "getaway": 17.22, "refresh": 25.17, "lofi": 16.97, "jazzpop": 0, "normal": 31.68, "southkorea": 23.97, "diary": 0.07, "sun": 21.55, "jazzhop": 0.12, "funk": 9.86, "sunrise": 25.4,
         "summerfunk": 47.5, "breeze": 0.02, "nostalgia": 41.92, "disco": 0.02, "fine": 12.15, "sweetbossa": 0, "lovefight": 0.44,
         "perfect": 3.4, "coast": 5, "noworries": 1.9, "sweetlove": 36, "california": 53.2, "seventeen": 48.4, "wannaknow": 12, "goodtogo": 4.6}  # skip intros too quiet to hear under a short scene

# the groups of the editor's music panel. POP is a group of its own; a track that is in none is still in the full list
KIND = {k: kind for kind, keys in {
    "upbeat": "getaway refresh normal diary sun funk sunrise summerfunk breeze nostalgia disco fine lovefight",
    "cafe": "stroll bossa elevator cafe city jazzpop lofi jazzhop sweetbossa",
    "calm": "waltz satie dream forest fireflies",
    "fun": "sneaky carefree parade riley duck quirky think farmer",
    "grand": "fairy hero magistar moonlight snowqueen",
    "folk": "tearoots shenyang flute mcginty galway tara rivervalley",
    "korean": "boat boatfast jindo ganggang taepyeong arirang youth tongtong haegeum southkorea",
}.items() for k in keys.split()} | dict.fromkeys(POP, "song")


def mine():
    return json.loads(MINE.read_text()) if MINE.exists() else {}


def tracks():
    return {**mine(), **TRACKS}


def level(raw, out, start=0):
    log = subprocess.run([FF, "-hide_banner", "-nostdin", "-ss", str(start), "-i", str(raw), "-map", "0:a:0", "-af", "ebur128", "-f", "null", "-"], capture_output=True, text=True).stderr
    lufs = float(re.findall(r"I: +(-?[\d.]+) LUFS", log)[-1])
    subprocess.run([FF, "-v", "error", "-nostdin", "-y", "-ss", str(start), "-i", str(raw), "-map", "0:a:0", "-map_metadata", "-1", "-af", f"volume={-16 - lufs:.2f}dB,alimiter=limit=0.9:level=0", "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "192k", str(out)], check=True)
    return lufs


def add(raw, title):
    """A song of the user's own. The key comes from the content, so the same file twice is one song."""
    raw = Path(raw); key = "my" + hashlib.sha1(raw.read_bytes()).hexdigest()[:10]
    if not (OUT / f"{key}.m4a").exists():
        OUT.mkdir(parents=True, exist_ok=True)
        half = raw.with_suffix(".level.m4a")
        try:
            if level(raw, half) < -60:
                raise ValueError("no sound in it")
            half.replace(OUT / f"{key}.m4a")
        finally:
            half.unlink(missing_ok=True)
    tmp = MINE.with_suffix(".tmp"); tmp.write_text(json.dumps({key: title, **{k: t for k, t in mine().items() if k != key}}, ensure_ascii=False, indent=1)); tmp.replace(MINE)
    return key


def get(item):
    key, title = item
    out, raw = OUT / f"{key}.m4a", OUT / f"{key}.mp3"
    if out.exists():
        return f"{key}: ready"
    if key in GONGU and not raw.exists():  # that site refuses scripts
        return f"{key}: download https://gongu.copyright.or.kr/gongu/wrt/wrt/view.do?wrtSn={GONGU[key][0]}&menuNo=200020 as {raw}"
    url = "https://archive.org/download/" + urllib.parse.quote("/".join(POP[key][:2])) if key in POP else URL + urllib.parse.quote(title + ".mp3")
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    if not raw.exists():
        raw.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    lufs = level(raw, out, START.get(key, 0))
    raw.unlink()
    return f"{key}: {title}, {lufs} LUFS"


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(4) as ex:
        for line in ex.map(get, TRACKS.items()):
            print(line)
