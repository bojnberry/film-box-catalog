# Movie Box Scanner

Photograph DVD/Blu-ray boxes or shelf spines, extract movie titles, confirm them, and keep a searchable library in a SQLite file on your machine.

## How scanning works (in order)

1. **Grok Vision (xAI API)** when `XAI_API_KEY` is set — best for angled spines  
2. **Ollama** if a local daemon is running (e.g. `llava`) — free, fully on your Mac  

If neither provider succeeds, scanning stops and displays the error.

> ChatGPT / Grok chat / Copilot subscriptions are **not** API keys. For Grok Vision you need a key from [console.x.ai](https://console.x.ai).

## Features

- Upload a shelf photo (JPEG, PNG, WebP, GIF)
- Grok or Ollama extracts candidate titles + media format
- Review detected titles against the library, accept specific copies, or export the comparison as CSV
- Searchable SQLite library with format, genre, tag, and ownership filters
- Persistent sorting, independent row selection, and bulk edits
- Per-movie page: IMDb link, genres, watched + date, tags
- Optional OMDb enrichment for IMDb links and genres

- Watch shortlist with three randomized picks and filters for watched status, format, genre, and tag

## Setup

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3456](http://localhost:3456). From a phone on the
same Wi-Fi, open `http://<computer’s 192.168.x.x address>:3456`. Next.js
allows the computer’s active addresses in that range at startup. Restart the
dev server if its LAN address changes.

### Option A — Grok Vision (recommended)

1. Create an API key at [console.x.ai](https://console.x.ai) (pay-as-you-go; separate from grok.com chat)
2. Put it in `.env.local`:

```bash
XAI_API_KEY=xai-...
```

### Option B — Free local Ollama

```bash
# https://ollama.com
ollama pull llava
ollama serve   # if it is not already running
```

No key needed. The app detects `http://127.0.0.1:11434` automatically.

### Environment

| Variable | Required | Description |
| --- | --- | --- |
| `XAI_API_KEY` | Recommended | xAI API key for Grok Vision |
| `GROK_API_KEY` | No | Alias for `XAI_API_KEY` |
| `XAI_VISION_MODEL` | No | Default `grok-4.7` |
| `OLLAMA_BASE_URL` | No | Default `http://127.0.0.1:11434` |
| `OLLAMA_VISION_MODEL` | No | Default `llava` |
| `OMDB_API_KEY` | Recommended | Free key from [omdbapi.com](https://www.omdbapi.com/apikey.aspx) for IMDb + genres |
| `SQLITE_PATH` | No | SQLite file path (default `data/movies.db`) |

## Scripts

- `npm run dev` — development server on port **3456**
- `npm run build` — production build
- `npm start` — production server on port **3456**
- `npm test` — Node tests using isolated SQLite databases
- `npm run lint` — ESLint

## Data

Movies are stored in SQLite (`data/movies.db` by default). That folder is gitignored. Each entry represents a physical copy. Same-format additions and moves can
be confirmed from the ownership warning. The same-format filter includes
possible matches and shows their counts separately. The multiple-format
filter counts confirmed matches in known formats. See [AGENTS.md](AGENTS.md) for the
WAL-safe backup and restore procedure and isolated development setup.

## Physical editions

Open a copy and add optional edition details: distributor, edition name,
barcode, catalogue number, region, and notes. Library search includes all
six fields. Enter barcodes as text to preserve leading zeroes. Edition details
belong to each copy and are included in CSV export and restore. Older exports
can still be imported and leave the new fields blank.

## CSV backup and restore

In Library, use **Export library as CSV** to save the collection and
**Import library CSV** to restore it. Import adds every copy in the file,
including intentional duplicates. Use an empty library for a complete restore.
If an ID is already in use, the imported copy receives a new one. Tags, genres,
IMDb IDs, watched status, and timestamps are restored without a metadata lookup.
The JSON label columns in new exports preserve labels containing semicolons.
Older exports use the displayed semicolon-separated labels. Keep the original
CSV headers and use the unchanged export for backup and restore.

Open a copy in Library and use **Save title** to rename it while retaining its
metadata.

## Themes

Use the colour theme selector in the header to switch palettes. Legacy is the
default. The browser remembers your preference, and the page applies it before
the first paint.

To add a palette, define its semantic colours in
[src/styles/themes.css](src/styles/themes.css) and register its ID and display
name in [src/lib/themes.ts](src/lib/themes.ts). Components use the shared
Tailwind colour utilities. Run `npm test` to check the new palette's contrast
and startup behaviour.

## Cast rankings

Set TMDB_READ_TOKEN in .env.local to your [TMDB API Read Access Token](https://www.themoviedb.org/settings/api).
Restart the server and select **Stats → Load TMDB cast**. The server sends IMDb IDs to TMDB
and caches successful movie and series cast lists in SQLite. Pause and resume as needed.
Unmatched titles remain eligible for later lookups. OMDb credits work independently.
Actor and actress rankings use TMDB gender codes 2 and 1. Cast includes all categories.
Rankings combine identical names and count distinct films. View all opens a searchable list.

## Keep, sell, and track proceeds

Every existing and new copy starts **Undecided**. Change its selling status to
**Keep** or **Sell** in Library or on a movie's detail page, or select multiple
rows and use **Change Keep / Sell status** in the bulk toolbar. Filter by selling
status alongside the existing duplicate and format filters. A multi-film case
shares one status, so changing a companion changes the whole physical case.

The **Sales** tab shows case counts, the selling list, a CAD proceeds total
(the Mac Studio fund), and completed sales. Export the selling list (one row
per physical case, including edition details) or the sales history as CSV.
To record money already received, select one case or a whole lot and enter
the total amount received in CAD once. The app asks for confirmation, then
archives every film's full library record and removes the selected physical
cases from active ownership in a single SQLite transaction. This keeps
duplicate detection, stats and watch recommendations accurate. A multi-film
case is not charged three times; sale totals are recorded in integer cents.

Use **Undo sale** to return the archived copies to the Sell list and subtract
the amount from proceeds. The individual sale archive is also a restorable
library CSV. Do not manually import an archive and then undo the same sale.
Library exports preserve selling status; older exports import as Undecided.
Sales history is not included in the active-library CSV, so retain a full
SQLite backup for the complete ledger and archives. Back up the database using
the online backup procedure in AGENTS.md before updating.
