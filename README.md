# Movie Box Scanner

Photograph DVD/Blu-ray boxes or shelf spines, extract movie titles, confirm them, and keep a searchable library in a SQLite file on your machine.

## How scanning works

1. **OpenAI Vision** (recommended) when `OPENAI_API_KEY` is set — much better on angled spines and mixed fonts  
2. **Local Tesseract OCR** otherwise — no key needed, but expect more cleanup on the confirm screen  

Offline mode preprocesses the photo (contrast / sharpen / upscale) and tries multiple rotations before reading text.

## Features

- Upload a shelf photo (JPEG, PNG, WebP, GIF)
- Vision or Tesseract extracts candidate titles
- Review, edit, or remove reads before saving
- Searchable SQLite library with manual add and delete

## Setup

```bash
npm install
cp .env.example .env.local
# set OPENAI_API_KEY for good shelf reads
npm run dev
```

Open [http://localhost:3456](http://localhost:3456).

If you use Tesseract only, the first scan downloads English language data (cached under `data/tessdata`).

### Tips for better reads

- Prefer **Vision** for real shelves (`OPENAI_API_KEY` in `.env.local`)
- Shoot spines as straight-on and sharp as you can
- Always review the confirm list before adding to the library

### Environment

| Variable | Required | Description |
| --- | --- | --- |
| `OPENAI_API_KEY` | Recommended | Enables Vision scanning |
| `SQLITE_PATH` | No | SQLite file path (default `data/movies.db`) |

## Scripts

- `npm run dev` — development server on port **3456**
- `npm run build` — production build
- `npm start` — production server on port **3456**

## Data

Movies are stored in SQLite (`data/movies.db` by default). That folder is gitignored. Duplicate titles are skipped using a normalized title key.
