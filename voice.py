"""Find where people actually talk -> web/data/<trip>/voice.json {clip: [[start, end, pitch Hz], ...]}. Nothing leaves this Mac.
The edit uses it to cut silence; pitch helps tell the speakers apart (0 = unclear).
usage: .venv/bin/python voice.py   (needs onnxruntime and out/models/silero_vad.onnx, see README)"""
import json, subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import imageio_ffmpeg
import numpy as np
import onnxruntime as ort

ROOT = Path(__file__).resolve().parent
FF, SR, N = imageio_ffmpeg.get_ffmpeg_exe(), 16000, 512
LOUD = .42  # how far between the place's noise and our voices the cut-off sits
opt = ort.SessionOptions(); opt.intra_op_num_threads = 1
NET = ort.InferenceSession(str(ROOT / "out/models/silero_vad.onnx"), opt)


def pitch(x):
    """Median fundamental of the voiced frames, by autocorrelation."""
    out = []
    for i in range(0, len(x) - 1024, 512):
        f = x[i:i + 1024] - x[i:i + 1024].mean()
        a = np.fft.irfft(np.abs(np.fft.rfft(f * np.hanning(1024), 4096)) ** 2)[:240]
        lag = 45 + int(a[45:].argmax())  # 67-355 Hz
        if a[lag] > .45 * a[0] > 0:
            out.append(SR / lag)
    return round(float(np.median(out))) if len(out) > 3 else 0


def spans(p, on=.5, off=.35, join=.2, least=.12):
    """Speech probability per 32 ms window -> [start, end] with short breaths kept inside."""
    out, start = [], None
    for i, v in enumerate([*p, 0]):
        t = i * N / SR
        if start is None and v >= on:
            start = t
        elif start is not None and v < off:
            if out and start - out[-1][1] < join:
                out[-1][1] = t
            else:
                out.append([start, t])
            start = None
    return [s for s in out if s[1] - s[0] >= least]


def clip(path):
    raw = subprocess.run([FF, "-v", "error", "-i", path, "-vn", "-af", "highpass=f=90", "-ar", str(SR), "-ac", "1", "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32)
    state, tail, p, lev = np.zeros((2, 1, 128), np.float32), np.zeros(64, np.float32), [], []
    for i in range(0, len(x) - N, N):
        w = np.concatenate([tail, x[i:i + N]]); tail = x[i + N - 64:i + N]
        y, state = NET.run(None, {"input": w[None], "state": state, "sr": np.array(SR, np.int64)})
        p.append(float(y[0, 0]))
        lev.append(float((np.abs(np.fft.rfft(x[i:i + N] * np.hanning(N)))[8:128] ** 2).sum()))  # 250-4000 Hz
    p, lev = np.array(p), 10 * np.log10(np.convolve(lev, np.ones(3) / 3, "same") + 1e-9)
    lo, hi = np.percentile(lev, (10, 95))  # strangers in the background are speech too: keep only what stands out from this place's noise
    p = np.where(lev > lo + max(5, LOUD * (hi - lo)), p, 0)
    return [[round(a, 2), round(b, 2), pitch(x[int(a * SR):int(b * SR)])] for a, b in spans(p)]


if __name__ == "__main__":
    assert spans([0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0]) == [[.032, .448]]  # one breath stays inside
    for f in sorted((ROOT / "web/data").glob("*/scan.json")):
        todo = [r for r in json.loads(f.read_text())["items"] if r["kind"] == "video" and "dup_of" not in r and r.get("audio")]
        with ThreadPoolExecutor(4) as ex:
            got = dict(zip([r["name"] for r in todo], ex.map(clip, [r["path"] for r in todo])))
        f.with_name("voice.json").write_text(json.dumps(got, ensure_ascii=False))
        print(f.parent.name, len(got), "clips", round(sum(b - a for v in got.values() for a, b, _ in v)), "s of speech")
