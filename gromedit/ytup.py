"""One browser session that stays open for a YouTube upload (Aside, signed in). Steps: profile/youtube.md

usage: .venv/bin/python -m gromedit.ytup open &             -> keeps the session until `close`
       .venv/bin/python -m gromedit.ytup run <name> < x.js  -> runs it in that session and prints its output; pictures from display() go to /tmp/ytup/<name>_1.png
       .venv/bin/python -m gromedit.ytup close"""
import base64, json, subprocess, sys, time
from pathlib import Path

DIR = Path("/tmp/ytup"); IN, OUT = DIR / "in", DIR / "out"


def put(path, text):
    tmp = path.with_suffix(".tmp"); tmp.write_text(text); tmp.replace(path)


def serve():
    for d in (IN, OUT):
        d.mkdir(parents=True, exist_ok=True)
        for f in d.iterdir():
            f.unlink()
    p = subprocess.Popen(["aside", "mcp"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=open(DIR / "err", "w"), text=True, bufsize=1); n = 0

    def rpc(method, params, note=False):
        nonlocal n
        msg = {"jsonrpc": "2.0", "method": method, "params": params}
        if not note:
            n += 1; msg["id"] = n
        p.stdin.write(json.dumps(msg) + "\n"); p.stdin.flush()
        while not note:
            line = p.stdout.readline()
            if not line:
                sys.exit("aside stopped, see /tmp/ytup/err")
            r = json.loads(line)
            if r.get("id") == n and "method" not in r:
                return r
    rpc("initialize", {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "claude-code", "version": "1"}}); rpc("notifications/initialized", {}, True)
    while not (IN / "close").exists():
        for f in sorted(IN.glob("*.json")):
            code = f.read_text(); f.unlink(); text = ""; i = 0
            r = rpc("tools/call", {"name": "repl", "arguments": {"code": code, "agent": "claude-code", "title": "YouTube upload"}})
            for c in r.get("result", {}).get("content", []):
                if c["type"] == "image":
                    i += 1; (DIR / f"{f.stem}_{i}.png").write_bytes(base64.b64decode(c["data"]))
                else:
                    text += c.get("text", "") + "\n"
            put(OUT / f"{f.stem}.txt", text or json.dumps(r))
        time.sleep(.2)
    p.stdin.close(); p.wait(20)


def run(name, code):
    out = OUT / f"{name}.txt"; out.unlink(missing_ok=True); put(IN / f"{name}.json", code)
    for _ in range(900):
        if out.exists():
            return print(out.read_text())
        time.sleep(.2)
    sys.exit("no answer in 3 minutes")


if __name__ == "__main__":
    what, *rest = sys.argv[1:] or sys.exit(__doc__)
    if what == "open":
        serve()
    elif what == "run" and rest:
        run(rest[0], sys.stdin.read())
    elif what == "close":
        (IN / "close").touch()
    else:
        sys.exit(__doc__)
