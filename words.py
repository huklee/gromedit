"""Word-level speech-to-text for the edits -> web/data/<trip>/words.json {clip: [[start, end, word], ...]}. Nothing leaves this Mac.
Unlike transcribe.py it works in short pieces cut at quiet points, so times are tight enough to remove pauses.
usage: .venv/bin/python words.py <slug-prefix> ["names and places that come up"]   (needs out/models/turbo.bin, see README)"""
import json, subprocess, sys
from pathlib import Path
import imageio_ffmpeg
import numpy as np
from pywhispercpp.model import Model

ROOT, SR = Path(__file__).resolve().parent, 16000


def pieces(x, most=24):
    """Split points at the quietest moment of each 12-24 s stretch."""
    cuts, lev = [0], np.convolve(np.abs(x), np.ones(3200) / 3200, "same")
    while len(x) - cuts[-1] > most * SR:
        a = cuts[-1] + most // 2 * SR
        cuts.append(a + int(lev[a:cuts[-1] + most * SR].argmin()))
    return [*zip(cuts, [*cuts[1:], len(x)])]


if __name__ == "__main__":
    model = Model(str(ROOT / "out/models/turbo.bin"), n_threads=4, print_progress=False, print_realtime=False)
    f = next((ROOT / "web/data").glob(sys.argv[1] + "*/scan.json"))
    got = {}
    for r in json.loads(f.read_text())["items"]:
        if r["kind"] != "video" or "dup_of" in r or not r.get("audio"):
            continue
        raw = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", r["path"], "-vn", "-af", "highpass=f=100,dynaudnorm=f=300:g=15:m=6", "-ar", str(SR), "-ac", "1", "-f", "f32le", "-"],
                             capture_output=True, check=True).stdout
        x, out = np.frombuffer(raw, np.float32).copy(), []
        for a, b in pieces(x):
            for s in model.transcribe(x[a:b], language="ko", no_context=True, token_timestamps=True, max_len=1, split_on_word=True, initial_prompt=sys.argv[2] if len(sys.argv) > 2 else ""):
                if s.text.strip():
                    out.append([round(a / SR + s.t0 / 100, 2), round(a / SR + s.t1 / 100, 2), s.text.strip()])
        got[r["name"]] = out
        f.with_name("words.json").write_text(json.dumps(got, ensure_ascii=False))
    print(f.parent.name, len(got), "clips", sum(map(len, got.values())), "words")
