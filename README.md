<div align="center">
  <img src="docs/logo.png" width="140" alt="gromedit logo: a clay beagle with a clapperboard hat">
  <h1>gromedit</h1>
  <p><strong>Trip photos and videos in, vlogs out.</strong><br>Claude makes the first cut. You finish it on your phone or computer.</p>
  <p>
    <img src="https://img.shields.io/badge/platform-macOS-lightgrey?style=flat" alt="Platform: macOS">
    <img src="https://img.shields.io/badge/Node.js-no%20dependencies-5FA04E?style=flat&logo=nodedotjs&logoColor=white" alt="Node.js, no dependencies">
    <img src="https://img.shields.io/badge/Python-3.12-3776AB?style=flat&logo=python&logoColor=white" alt="Python 3.12">
  </p>
  <p><b>English</b> · <a href="README.ko.md">한국어</a></p>
  <p>
    <a href="#features">Features</a> ·
    <a href="#quick-start">Quick start</a> ·
    <a href="#usage">Usage</a> ·
    <a href="#how-it-works">How it works</a> ·
    <a href="docs/reference.md">Reference</a>
  </p>
</div>

gromedit turns a folder of trip footage into a captioned vlog with music. [Claude Code](https://claude.com/claude-code) picks the scenes and writes the first edit, and you change it in a web editor that works on a phone. Both work on the same edit file, so you can go back and forth.

<p align="center">
  <img src="docs/screenshots/editor.webp" width="100%" alt="The editor on a computer: sources, preview, settings of the cut and the timeline">
</p>

> [!NOTE]
> This is a personal project that runs on one Mac.

## Features

- **First cut by Claude**: choose a trip, a style, a length and how many films to make, then send the request.
- **Web editor**: trim, reorder, caption and add music on a phone or a computer.
- **Ask for changes**: write what you want in the editor, and follow every request in one queue.
- **Fast re-renders**: only the cuts that changed are encoded again.
- **Originals stay untouched**: your trip folders are only ever read.
- **Local speech tools**: speech detection and transcription run on your Mac.
- **Trip finder**: Claude looks through one year of Google Photos for trips, only when you ask.
- **English and Korean**: English at first; change it in the settings. Requests to Claude are written in the same language.
- **YouTube upload**: Claude uploads a finished film through your signed-in browser and saves the link.

## Screenshots

**Choose a trip and a style, and Claude makes the first cut**

<img src="docs/screenshots/create.webp" width="100%" alt="The create page with trips, styles and a request box">

**Edit on the phone, or ask Claude for a change**

<img src="docs/screenshots/phone.webp" width="100%" alt="Three phone screens: the film list, the editor and a request to Claude">

## Quick start

### Requirements

- macOS, tested with version 26 (rendering uses VideoToolbox, `sips` and a system font)
- [Node.js](https://nodejs.org), tested with version 26
- [uv](https://docs.astral.sh/uv/), which sets up Python 3.12
- [Claude Code](https://claude.com/claude-code), for first cuts and larger changes

FFmpeg comes with the Python packages.

### Install

```bash
git clone https://github.com/huklee/gromedit.git
cd gromedit

# Python environment
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt

# Caption fonts and the speech detection model
mkdir -p out/fonts out/models
curl -L -o out/fonts/Jua-Regular.ttf https://github.com/google/fonts/raw/main/ofl/jua/Jua-Regular.ttf
curl -L -o out/fonts/BlackHanSans-Regular.ttf https://github.com/google/fonts/raw/main/ofl/blackhansans/BlackHanSans-Regular.ttf
curl -L -o out/models/silero_vad.onnx https://github.com/snakers4/silero-vad/raw/master/src/silero_vad/data/silero_vad.onnx

# Sound effects and background music
.venv/bin/python -m gromedit.sfx
.venv/bin/python -m gromedit.bgm   # 34 tracks, can take a long time
```

`gromedit/bgm.py` also prints links for 28 Gongu Madang tracks, because that site blocks scripts. To use them, download each one to the path it shows and run `.venv/bin/python -m gromedit.bgm` again.

### Run

```bash
.venv/bin/python -m gromedit.scan "/path/to/trip folder"   # read a trip
.venv/bin/python -m gromedit.library                       # make previews for the editor
npm start                                                 # open http://127.0.0.1:58462
```

The server listens on this Mac only and has no login. To use it on a phone, put it behind a private network such as [Tailscale Serve](https://tailscale.com/kb/1312/serve).

## Usage

1. **Add a trip.** Run `.venv/bin/python -m gromedit.scan` on a folder, or upload photos and videos on the create page.
2. **Request a film.** Choose the style, length and number of films. Send the request to a Claude Code thread, or copy it and paste it into Claude Code yourself.
3. **Edit.** Open the film, change cuts, captions and music, or ask Claude for a change.
4. **Export.** Export in the editor, or run `.venv/bin/python -m gromedit.project render <id>`.

Sending requests straight from the page needs a local relay, described in the [reference](docs/reference.md#sending-requests-to-claude). Copying works without it.

<details>
<summary><strong>Optional: transcribe speech for captions</strong></summary>

<br>

Download the Whisper model (574 MB), then run the transcription. You can delete the model afterwards.

```bash
curl -L -o out/models/turbo.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
.venv/bin/python -m gromedit.transcribe [trip-prefix]
```

</details>

## How it works

| Step | What happens | Where |
|---|---|---|
| Scan | Reads capture times, sizes and small frames from the originals | `gromedit/scan.py` |
| Extract | Makes 540p previews, film strips and loudness data, once per file | `gromedit/library.py` |
| Edit | Keeps the whole film in one file, `projects/<id>.json`, with its history | `gromedit/project.py`, `web/` |
| Render | Encodes each cut, keeps it in a cache and joins the cuts into an MP4 | `gromedit/render.py` |

The web pages are plain JavaScript with no build step, and `server/index.mjs` uses only the Node.js standard library.

### Your data

`projects/`, `out/` and `web/data/` hold your edits, footage copies and finished films. Git ignores them, so **back up `projects/` yourself**.

Footage is processed on your Mac. When Claude edits, the frames, transcripts and notes it reads are sent to Anthropic.

## Documentation

- [Reference](docs/reference.md): commands, data files, the request queue, deleting and restoring films
- `profile/vlog.md`: your own editing rules, in any language. Write this file yourself; every request tells Claude to follow it. Git ignores it
- [YouTube upload](profile/youtube.md) and [trip finder](profile/find-trips.md): the steps Claude follows (Korean)

## Development

### Project structure

```
gromedit/   Python: scan trips, keep edits, render films, music and sounds
server/     Node.js server: one file per task, addresses in api.mjs
web/        Pages, with js/, css/ and assets/
profile/    Editing rules Claude follows (Korean)
tests/      Automated tests
tools/      Checks for finished films, and benchmarks
docs/       Reference
```

### Tests

```bash
npm test
```

Run `.venv/bin/python -m gromedit.library` once before the tests, because one of them needs the folder it creates. For speed measurements, see [benchmarks](docs/reference.md#benchmarks).

## Credits

- Music by Kevin MacLeod ([incompetech.com](https://incompetech.com)), Gongu Madang and Internet Archive artists. `gromedit/bgm.py` lists the sources. **Credit each track you use when you publish a film.**
- The screenshots show made-up trips, with photos from [Unsplash](https://unsplash.com) through [Lorem Picsum](https://picsum.photos)
- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL
- [FFmpeg](https://ffmpeg.org), [whisper.cpp](https://github.com/ggerganov/whisper.cpp), [Silero VAD](https://github.com/snakers4/silero-vad), and the Jua and Black Han Sans fonts

## License

No license has been chosen yet, so all rights are reserved.
