# Movie Box Scanner

Photograph DVD/Blu-ray boxes or shelf spines, extract movie titles with OpenAI Vision, confirm them, and keep a searchable library in a local SQLite file on your machine.

## Features

- Upload a shelf photo (JPEG, PNG, WebP, GIF)
- Vision extracts titles (demo titles if no API key)
- Review, edit, or remove reads before saving
- Searchable SQLite library with manual add and delete

## Setup

```bash
npm install
cp .env.example .env.local
# edit .env.local and set OPENAI_API_KEY
npm run dev
```

Open [http://localhost:3456](http://localhost:3456).

### Environment

| Variable | Required | Description |
| --- | --- | --- |
| `OPENAI_API_KEY` | For real scans | OpenAI API key used by `/api/scan` |
| `SQLITE_PATH` | No | SQLite file path (default `data/movies.db`) |

Without `OPENAI_API_KEY`, scans still work with a small set of demo titles so you can try the confirm/save/search flow.

## Scripts

- `npm run dev` — development server on port **3456**
- `npm run build` — production build
- `npm start` — production server on port **3456**

## Data

Movies are stored in SQLite (`data/movies.db` by default). That folder is gitignored. Duplicate titles are skipped using a normalized title key.
