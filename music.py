"""Synthesize three small original loops (no licence needed) -> out/music/*.wav"""
import wave
from pathlib import Path
import numpy as np

SR = 48000
OUT = Path(__file__).resolve().parent / "out" / "music"
rng = np.random.default_rng(7)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)


def note(m, sec, kind):
    t = np.arange(int(sec * SR)) / SR
    f = hz(m)
    if kind == "pad":
        x = sum(np.sin(2 * np.pi * f * d * t) for d in (.997, 1, 1.003)) / 3 + .2 * np.sin(4 * np.pi * f * t)
        return x * np.clip(t / .5, 0, 1) * np.clip((sec - t) / .7, 0, 1)
    if kind == "bass":
        return (np.sin(2 * np.pi * f * t) + .3 * np.sin(4 * np.pi * f * t)) * np.exp(-2.5 * t) * np.clip(t / .005, 0, 1)
    # soft electric piano / pluck
    return (np.sin(2 * np.pi * f * t + 1.2 * np.exp(-6 * t) * np.sin(4 * np.pi * f * t))) * np.exp(-(5 if kind == "pluck" else 2.2) * t) * np.clip(t / .004, 0, 1)


def kick():
    t = np.arange(int(.28 * SR)) / SR
    return np.sin(2 * np.pi * (48 * t + 9 * (1 - np.exp(-28 * t)))) * np.exp(-11 * t)


def hiss(sec, decay):
    t = np.arange(int(sec * SR)) / SR
    return np.diff(rng.normal(size=t.size + 1)) * np.exp(-decay * t) * .5


def build(name, bpm, chords, drums, lead, pad):
    beat, bars = 60 / bpm, len(chords)
    n = int(bars * 4 * beat * SR)
    x = np.zeros(n)

    def put(at, s, g):
        i = (int(at * beat * SR) + np.arange(s.size)) % n  # wrap tails so the loop is seamless
        np.add.at(x, i, s * g)

    for b, ch in enumerate(chords):
        o = b * 4
        for m in ch:
            put(o, note(m, 4 * beat + .6, "pad"), pad)
        for k in ([0, 2.5] if drums else [0]):
            put(o + k, note(ch[0] - 24, 1.6 * beat, "bass"), .34)
        for k, idx in lead:
            put(o + k, note(ch[idx % len(ch)] + 12 * (idx // len(ch)), 1.6, "pluck" if drums == 2 else "keys"), .17)
        if drums:
            for k in ([0, 1, 2, 3] if drums == 2 else [0, 2.5]):
                put(o + k, kick(), .6)
            for k in (1, 3):
                put(o + k, hiss(.18, 24), .22)
            for k in np.arange(.5, 4, 1):
                put(o + k, hiss(.05, 90), .13)
    x = np.tanh(x * 1.1)
    x *= .8 / np.abs(x).max()
    OUT.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype("<i2").tobytes())


if __name__ == "__main__":
    build("upbeat", 120, [[60, 64, 67, 71], [57, 60, 64, 67], [65, 69, 72, 76], [67, 71, 74, 77]] * 2, 2,
          [(0, 0), (.5, 2), (1, 3), (1.5, 1), (2, 4), (2.5, 2), (3, 3), (3.5, 5)], .05)
    build("lofi", 80, [[62, 65, 69, 72], [67, 71, 74, 77], [60, 64, 67, 71], [57, 60, 64, 67]] * 2, 1,
          [(0, 3), (.75, 1), (1.5, 2), (2.5, 4), (3.25, 2)], .07)
    build("calm", 60, [[57, 64, 69, 72], [53, 60, 69, 72], [60, 64, 67, 76], [55, 62, 67, 71]] * 2, 0,
          [(0, 2), (1.5, 3), (2.5, 1)], .11)
