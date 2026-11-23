# Movie Box Scanner

Photograph DVD/Blu-ray boxes or shelf spines, extract movie titles with **Tesseract OCR** (runs locally, no API key), confirm them, and keep a searchable library in a SQLite file on your machine.

## Features

- Upload a shelf photo (JPEG, PNG, WebP, GIF)
- Local Tesseract OCR reads text from the image
- Review, edit, or remove reads before saving
- Searchable SQLite library with manual add and delete

## Setup

```bash
npm install
cp .env.example .env.local   # optional — only needed for SQLITE_PATH
npm run dev
```

Open [http://localhost:3456](http://localhost:3456).

The first scan downloads Tesseract’s English language data (one-time) and can take longer; later scans are faster.

### Tips for better reads

- Shoot spines as straight-on as you can (angled text is harder for OCR)
- Prefer bright, sharp photos over dim shelf shots
- Always review the confirm list — OCR will misread some titles

### Environment

| Variable | Required | Description |
| --- | --- | --- |
| `SQLITE_PATH` | No | SQLite file path (default `data/movies.db`) |

## Scripts

- `npm run dev` — development server on port **3456**
- `npm run build` — production build
- `npm start` — production server on port **3456**

## Data

Movies are stored in SQLite (`data/movies.db` by default). That folder is gitignored. Duplicate titles are skipped using a normalized title key.
