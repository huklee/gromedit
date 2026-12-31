"""Local speech-to-text for every scanned clip -> web/data/<trip>/speech.json. Nothing leaves this Mac.
usage: .venv/bin/python transcribe.py [slug-prefix ...]   (needs out/models/turbo.bin, see README)"""
import json, subprocess, sys
from pathlib import Path
import imageio_ffmpeg
import numpy as np
from pywhispercpp.model import Model

ROOT = Path(__file__).resolve().parent
FF = imageio_ffmpeg.get_ffmpeg_exe()


def main():
    model = Model(str(ROOT / "out/models/turbo.bin"), n_threads=4, print_progress=False, print_realtime=False)
    for f in sorted((ROOT / "web/data").glob("*/scan.json")):
        if sys.argv[1:] and not f.parent.name.startswith(tuple(sys.argv[1:])):
            continue
        out = f.with_name("speech.json")
        done = json.loads(out.read_text()) if out.exists() else {}
        for r in json.loads(f.read_text())["items"]:
            if r["kind"] != "video" or "dup_of" in r or r["name"] in done or not r.get("audio"):
                continue
            raw = subprocess.run([FF, "-v", "error", "-i", r["path"], "-vn", "-af", "highpass=f=100", "-ar", "16000", "-ac", "1", "-f", "f32le", "-"],
                                 capture_output=True, check=True).stdout
            segs = model.transcribe(np.frombuffer(raw, np.float32).copy(), language="ko", no_context=True, extract_probability=True)
            done[r["name"]] = [[round(s.t0 / 100, 2), round(s.t1 / 100, 2), s.text.strip(), round(float(s.probability), 2)] for s in segs if s.text.strip()]
            out.write_text(json.dumps(done, ensure_ascii=False, indent=0))  # saved per clip so a stop loses nothing
            print(r["name"], len(done[r["name"]]), flush=True)


if __name__ == "__main__":
    main()
