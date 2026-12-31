"""Make the short comedy sounds the edits use (synthesised here, so there is no licence to credit) -> out/sfx/*.wav
usage: .venv/bin/python -m gromedit.sfx"""
import wave
from pathlib import Path
import numpy as np
from .paths import ROOT

OUT, SR = ROOT / "out/sfx", 48000
rng = np.random.default_rng(1)


def t(sec):
    return np.arange(int(sec * SR)) / SR


def tone(freq, sec, fall, harmonics=(1,)):
    """freq may be a number or a curve; fall = decay speed."""
    x = t(sec); ph = 2 * np.pi * np.cumsum(np.broadcast_to(freq, x.shape)) / SR
    return sum(a * np.sin((k + 1) * ph) for k, a in enumerate(harmonics)) * np.exp(-fall * x)


def noise(sec, lo, hi):
    n = int(sec * SR); f = np.fft.rfft(rng.standard_normal(n)); hz = np.fft.rfftfreq(n, 1 / SR)
    x = np.fft.irfft(f * ((hz > lo) & (hz < hi)), n)
    return x / np.abs(x).max()


def line(*notes):
    """[(start, sound)] laid on one track"""
    out = np.zeros(max(int(a * SR) + len(x) for a, x in notes))
    for a, x in notes:
        out[int(a * SR):int(a * SR) + len(x)] += x
    return out


def sounds():
    x = t(.45)
    bell = lambda f, s=.9: tone(f, s, 6, (1, .35, .2, .08))
    drum = lambda: tone(55 + 90 * np.exp(-t(.7) * 28), .7, 6, (1, .4, .2)) + .35 * noise(.7, 40, 900) * np.exp(-t(.7) * 22)
    horn = lambda f, s: np.tanh(2.2 * tone(f * (1 + .012 * np.sin(2 * np.pi * 6 * t(s))), s, 1.2, (1, .6, .45, .3, .2)))
    return {
        "pop": (tone(380 + 900 * t(.09) / .09, .09, 22), .5),
        "whoosh": (noise(.45, 300, 5000) * np.sin(np.pi * x / .45) ** 2, .32),
        "ding": (line((0, bell(1319)), (.09, bell(1760))), .42),
        "minus": (line((0, tone(330, .2, 9, (1, .5, .3))), (.14, tone(233, .4, 7, (1, .5, .3)))), .45),
        "boing": (tone(170 + 120 * np.sin(2 * np.pi * 9 * t(.6)) * np.exp(-t(.6) * 4), .6, 4, (1, .5, .25)), .5),
        "dudung": (line((0, drum()), (.2, 1.3 * drum())), .8),
        "fail": (line(*[(i * .27, horn(f, .3 if i < 3 else .8)) for i, f in enumerate((294, 277, 262, 247))]), .3),
        "shutter": (line((0, noise(.03, 1500, 9000) * np.exp(-t(.03) * 80)), (.07, noise(.05, 900, 7000) * np.exp(-t(.05) * 60))), .5),
        "twinkle": (line(*[(i * .06, bell(f, .6)) for i, f in enumerate((1568, 1976, 2349, 3136))]), .32),
        "tick": (line(*[(i * .5, tone(1900 if i % 2 else 2300, .04, 90)) for i in range(4)]), .45),
        "scratch": (line((0, noise(.13, 700, 6000) * np.linspace(.2, 1, int(.13 * SR))), (.14, noise(.16, 400, 3500) * np.linspace(1, .05, int(.16 * SR)))), .45),
    }


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (x, peak) in sounds().items():
        x = x / np.abs(x).max() * peak
        n = min(len(x), 240); x[-n:] *= np.linspace(1, 0, n)  # no click at the end
        with wave.open(str(OUT / f"{name}.wav"), "wb") as f:
            f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR)
            f.writeframes((np.repeat(x[:, None], 2, 1) * 32767).astype(np.int16).tobytes())
        print(name, round(len(x) / SR, 2), "s")
