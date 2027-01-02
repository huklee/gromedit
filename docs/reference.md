# Reference

Commands, data files and behaviour in detail. For setup, see the [README](../README.md).

## Commands

Run these in the repository. The ones that start with `gromedit.` are Python modules: `.venv/bin/python -m gromedit.scan "<folder>"`.

| Command | What it does |
|---|---|
| `gromedit.scan "<folder>"` | Adds a trip. Reload the page to see it. |
| `gromedit.library` | Prepares new source files for the editor and skips those already done. |
| `gromedit.voice` | Finds where people talk. |
| `gromedit.transcribe [trip-prefix]` | Transcribes speech for captions. |
| `gromedit.words <trip-prefix>` | Transcribes with a time for each word. |
| `gromedit.portrait "<folder>" "<new folder>"` | Makes landscape copies of portrait clips. |
| `gromedit.project show <id>` | Prints a film's timeline as text. |
| `gromedit.project render <id>` | Renders a film. |
| `gromedit.project index` | Rebuilds the list of films. |
| `gromedit.project youtube <id> <link>` | Saves a film's YouTube link. |
| `gromedit.project done <id> <key> "<summary>"` | Marks a request as finished. |
| `gromedit.spots find "<place>"` | Finds free photos of a place on Wikimedia Commons, for the map cards. Only the words you type are sent. |
| `gromedit.spots take <film> <key> <number or path>` | Saves one of them, or your own photo, for the map card of a film. |
| `gromedit.trips days <year>` | Lists days with many photos. |
| `gromedit.plans [style]` | Rebuilds the style examples on the create page from earlier films. Needed only to change an example. |
| `node server/index.mjs` | Serves the pages on `127.0.0.1:58462`. Set `PORT` to change the port. |

The cut format is described at the top of `gromedit/render.py`.

## Data files

| Path | Contents |
|---|---|
| `projects/<id>.json` | The edit. The web editor and `gromedit/project.py` both use it. |
| `projects/history/` | Earlier versions of each edit |
| `projects/asks/` | Requests to Claude and their summaries |
| `projects/trips/<year>.json` | Trips found in Google Photos |
| `projects/trips/keep/<trip>.json` | Photos to keep: Claude's suggestion and your changes |
| `projects/trips/keep/<trip>.bin.json` | What you confirmed to delete and what the bin of Google Photos has shown |
| `web/data/library.json` | Source files with their notes and transcripts |
| `web/data/<trip>/notes.json` | Clip notes and ratings |
| `web/data/media/` | 540p previews, film strips, and the music, sounds and fonts for the editor |
| `out/cache/` | Rendered cuts, up to 2.5 GB |
| `out/pieces/` | 360p preview pieces for phones, up to 1 GB |
| `out/uploads/<trip>/` | Files uploaded on the create page. HEIC becomes JPG and the rest are kept as they are. Never deleted automatically. |
| `out/music/` | The music list. Songs uploaded on the Music page are levelled like the others and kept in `cc/`, with their titles in `mine.json`. |
| `web/data/keep/` | Small copies of the photos of a trip, for sorting them |
| `out/trips/` | Files downloaded from Google Photos |

All of these are personal, so Git ignores them. `samples.py`, which holds the first cuts of earlier films, is ignored too because it contains real conversations. `tools/dry.py` and `tools/music.py` need it. Back up `samples.py` and `projects/` separately.

To rebuild a film defined in `samples.py`, run `.venv/bin/python -m gromedit.music`, then `.venv/bin/python samples.py <id>`.

## Web pages

| File | Role |
|---|---|
| `web/index.html`, `web/js/app.js` | Film list, create page and storage |
| `web/js/find.js` | Trip finder |
| `web/keep.html`, `web/js/keep.js` | Sorting the photos of a trip |
| `web/editor.html`, `web/js/editor.js` | Editor |
| `web/js/dom.js`, `web/js/icons.js` | Small helpers and icons of the editor |
| `web/js/ops.js` | Editing operations |
| `web/js/player.js` | Preview player |
| `web/js/prompt.js` | The text of requests to Claude |
| `web/js/relay.js` | Settings, sending requests and the queue |
| `web/js/i18n.js`, `web/js/ko.js` | Languages |

**Preview.** Opening a film loads the parts it uses, its music and its sounds in playing order. The play button turns on when enough has loaded to play without stopping.

**Film list.** Tapping a film with a YouTube link opens YouTube. Tapping any other film opens the editor. The ⋯ menu has edit, upload to YouTube and delete.

## Languages

The pages, the server's answers and the requests to Claude are in English or Korean. English is the default. Each browser keeps its own choice, made in the settings. Film titles, captions and notes stay as they were written, and the caption language is a separate setting of each new film (Korean at first).

The code is written in English, and `web/js/ko.js` holds the Korean for each sentence. To add a language, make a file like it, add it to `LANGS` and `WORDS` in `web/js/i18n.js`, and load it in both pages. `tests/i18n.test.mjs` finds sentences without a translation.

## Sending requests to Claude

The create page and the editor send requests to a Claude Code thread through a local relay, slk-bridge, at `127.0.0.1:47833/relay`. Set `TRIP_RELAY` to use another address, and `TRIP_BRIDGE` (`https://127.0.0.1:8001`) for the chat itself. Enter the thread ID in the page settings. It is saved in `projects/relay-thread.txt`.

Claude reports the end of a request with `.venv/bin/python -m gromedit.project done`. A red dot then appears on the film until you open it, and the summary stays in its history.

| Request | File in `projects/asks/` | Command when finished |
|---|---|---|
| Change to a film | `<id>.json` | `.venv/bin/python -m gromedit.project done <id> <key> "<summary>"` |
| New film | `new.json` | `.venv/bin/python -m gromedit.project done new <key> "<summary>" <new id ...>` |
| Free request from the queue | `free.json` | `.venv/bin/python -m gromedit.project done free <key> "<summary>" [<changed id>]` |
| Trip search | `scan.json` | `.venv/bin/python -m gromedit.project done scan <key> "<summary>"` |

**Queue.** The queue button at the upper right lists running and waiting requests for all films, then everything Claude has finished, by day. Finished requests show how long they took, counted from when they were sent or when the one before them ended. Changes made without a request have no time. When Claude waits for your approval or ends its turn with a question, the button shows a red "!" and the request shows the question and a link to the thread. Tap a finished item to open its film. The box at the bottom sends any request.

## Trip finder

Choose a year to have Claude look for trips in that year of Google Photos. It never runs by itself. The steps are in [`profile/find-trips.md`](../profile/find-trips.md).

Photo counts per year come from the list of capture times that gphotos-sidecar keeps on this Mac. Set `TRIP_LIBRARY` to use another file. Google Photos opens photos that only your partner shared under the partner's address. To make those links work, save the id after `partner/` in `projects/google-partner.txt`.

Making a film from a found trip asks Claude to download that period to `out/trips/` first.

## Sorting the photos of a trip

After a film is finished, open its ⋯ menu and choose **Sort the trip photos**. The page shows every photo and video of that trip in Google Photos, day by day, and what stays and what goes. Nothing is deleted until you confirm.

- **Moments** puts photos taken less than 90 seconds apart side by side. **At a glance** fits a whole day on one screen. **Only what stays** gathers the photos to keep. Tap a photo to see it over the whole screen.
- Claude suggests up to 10 photos and 3 videos a day. You can keep as many as you like. A day without a suggestion counts nothing as going.
- If a film of the trip is not exported, or has changes that are not in the finished film, the page warns you first.
- The first time you open a trip, its previews are made from the files already on this computer, and they fill in as they are ready. Claude gets the ones that are not here when you ask for a suggestion.
- The trip must be in the trip finder, because the list of its photos comes from there. Photos that only your partner has are not included.

**Delete what goes** asks which days, then moves those photos to the bin of Google Photos, where you can restore them for 30 days. It runs in the background in your signed-in browser ([`gromedit/bin.py`](../gromedit/bin.py)), so the page can be closed.

- It starts only when every film of the trip is on YouTube: the link is saved in gromedit, and YouTube plays it in 1080p and as long as the finished film here.
- It moves one photo first and looks for it in the bin before it goes on. A photo counts as done only when the bin shows it.
- It stops without moving anything in that step when Google Photos selects something else than asked, looks different than expected or asks to sign in. Confirm again to go on with the rest.
- It never empties the bin and never deletes for good.

The steps Claude follows for a suggestion are in [`profile/keep-photos.md`](../profile/keep-photos.md). They use `gromedit/keep.py`.

## YouTube upload

Claude uploads through the signed-in browser with `gromedit/ytup.py`, following [`profile/youtube.md`](../profile/youtube.md), and saves the link with `gromedit/project.py youtube`.

## Deleting and restoring films

Hold a film in the list, or use the select button, to choose one or more films. The page asks twice before deleting.

The edit, its history, its requests and the finished film go to a folder in the macOS Trash whose name ends in `<id> <name>`. Originals and downloaded files are never deleted.

To restore a film, put the contents of `projects` and `web` from that folder back in the same places, then run `.venv/bin/python -m gromedit.project index`.

## Benchmarks

```bash
.venv/bin/python tools/bench.py                          # everything, about 9 minutes
.venv/bin/python tools/bench.py --only encode,web        # some parts
.venv/bin/python tools/bench.py --only whole --repeat 1  # two real films
```

The parts are `encode`, `film`, `web`, `start`, `feature` and `memory`. Results are compared with `out/bench/baseline.json`. Add `--save baseline` only to set a new baseline.
