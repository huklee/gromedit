# Reference

Commands, data files and behaviour in detail. For setup, see the [README](../README.md).

## Commands

Run Python scripts with `.venv/bin/python`.

| Command | What it does |
|---|---|
| `scan.py "<folder>"` | Adds a trip. Reload the page to see it. |
| `library.py` | Prepares new source files for the editor and skips those already done. |
| `voice.py` | Finds where people talk. |
| `transcribe.py [trip-prefix]` | Transcribes speech for captions. |
| `words.py <trip-prefix>` | Transcribes with a time for each word. |
| `portrait.py "<folder>" "<new folder>"` | Makes landscape copies of portrait clips. |
| `project.py show <id>` | Prints a film's timeline as text. |
| `project.py render <id>` | Renders a film. |
| `project.py index` | Rebuilds the list of films. |
| `project.py youtube <id> <link>` | Saves a film's YouTube link. |
| `project.py done <id> <key> "<summary>"` | Marks a request as finished. |
| `trips.py days <year>` | Lists days with many photos. |
| `plans.py [style]` | Rebuilds the style examples on the create page from earlier films. Needed only to change an example. |
| `node serve.mjs` | Serves the pages on `127.0.0.1:58462`. Set `PORT` to change the port. |

The cut format is described at the top of `render.py`.

## Data files

| Path | Contents |
|---|---|
| `projects/<id>.json` | The edit. The web editor and `project.py` both use it. |
| `projects/history/` | Earlier versions of each edit |
| `projects/asks/` | Requests to Claude and their summaries |
| `projects/trips/<year>.json` | Trips found in Google Photos |
| `web/data/library.json` | Source files with their notes and transcripts |
| `web/data/<trip>/notes.json` | Clip notes and ratings |
| `web/data/media/` | 540p previews, film strips, and the music, sounds and fonts for the editor |
| `out/cache/` | Rendered cuts, up to 2.5 GB |
| `out/pieces/` | 360p preview pieces for phones, up to 1 GB |
| `out/uploads/<trip>/` | Files uploaded on the create page. HEIC becomes JPG and the rest are kept as they are. Never deleted automatically. |
| `out/trips/` | Files downloaded from Google Photos |

All of these are personal, so Git ignores them. `samples.py`, which holds the first cuts of earlier films, is ignored too because it contains real conversations. `mapcard.py`, `checks/dry.py` and `checks/music.py` need it. Back up `samples.py` and `projects/` separately.

To rebuild a film defined in `samples.py`, run `music.py`, then `samples.py <id>`.

## Web pages

| File | Role |
|---|---|
| `web/index.html`, `app.js` | Film list, create page and storage |
| `web/find.js` | Trip finder |
| `web/editor.html`, `editor.js` | Editor |
| `web/ops.js` | Editing operations |
| `web/player.js` | Preview player |
| `web/prompt.js` | The text of requests to Claude |
| `web/relay.js` | Settings, sending requests and the queue |
| `web/i18n.js`, `ko.js` | Languages |

**Preview.** Opening a film loads the parts it uses, its music and its sounds in playing order. The play button turns on when enough has loaded to play without stopping.

**Film list.** Tapping a film with a YouTube link opens YouTube. Tapping any other film opens the editor. The ⋯ menu has edit, upload to YouTube and delete.

## Languages

The pages, the server's answers and the requests to Claude are in English or Korean. English is the default. Each browser keeps its own choice, made in the settings. Film titles, captions and notes stay as they were written, and the caption language is a separate setting of each new film (Korean at first).

The code is written in English, and `web/ko.js` holds the Korean for each sentence. To add a language, make a file like it, add it to `LANGS` and `WORDS` in `web/i18n.js`, and load it in both pages. `checks/i18n.test.mjs` finds sentences without a translation.

## Sending requests to Claude

The create page and the editor send requests to a Claude Code thread through a local relay, slk-bridge, at `127.0.0.1:47833/relay`. Set `TRIP_RELAY` to use another address. Enter the thread ID in the page settings. It is saved in `projects/relay-thread.txt`.

Claude reports the end of a request with `project.py done`. A red dot then appears on the film until you open it, and the summary stays in its history.

| Request | File in `projects/asks/` | Command when finished |
|---|---|---|
| Change to a film | `<id>.json` | `project.py done <id> <key> "<summary>"` |
| New film | `new.json` | `project.py done new <key> "<summary>" <new id ...>` |
| Free request from the queue | `free.json` | `project.py done free <key> "<summary>" [<changed id>]` |
| Trip search | `scan.json` | `project.py done scan <key> "<summary>"` |

**Queue.** The queue button at the upper right lists running and waiting requests for all films, then everything Claude has finished, by day. Finished requests show how long they took, counted from when they were sent or when the one before them ended. Changes made without a request have no time. Tap a finished item to open its film. The box at the bottom sends any request.

## Trip finder

Choose a year to have Claude look for trips in that year of Google Photos. It never runs by itself. The steps are in [`profile/find-trips.md`](../profile/find-trips.md).

Photo counts per year come from the list of capture times that gphotos-sidecar keeps on this Mac. Set `TRIP_LIBRARY` to use another file. Making a film from a found trip asks Claude to download that period to `out/trips/` first.

## YouTube upload

Claude uploads through the signed-in browser with `ytup.py`, following [`profile/youtube.md`](../profile/youtube.md), and saves the link with `project.py youtube`.

## Deleting and restoring films

Hold a film in the list, or use the select button, to choose one or more films. The page asks twice before deleting.

The edit, its history, its requests and the finished film go to a folder in the macOS Trash whose name ends in `<id> <name>`. Originals and downloaded files are never deleted.

To restore a film, put the contents of `projects` and `web` from that folder back in the same places, then run `project.py index`.

## Benchmarks

```bash
.venv/bin/python checks/bench.py                          # everything, about 9 minutes
.venv/bin/python checks/bench.py --only encode,web        # some parts
.venv/bin/python checks/bench.py --only whole --repeat 1  # two real films
```

The parts are `encode`, `film`, `web`, `start`, `feature` and `memory`. Results are compared with `out/bench/baseline.json`. Add `--save baseline` only to set a new baseline.
