<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Architecture and development

Next.js App Router pages live in `src/app`. Interactive React workspaces in
`src/components` call same-origin JSON route handlers. Use the existing UI
components and styling. Keep credential access, SQLite, and scanning on the
Node server. Apply `requireViewer` to API routes. Drizzle schema definitions
and SQLite initialization live in `src/lib/schema.ts` and `src/lib/db.ts`.

Use Node 22 or newer and install locked dependencies with `npm ci`. Always
set `SQLITE_PATH` to an isolated database when developing or verifying changes:

```sh
sandbox_db_dir="$(mktemp -d)"
export SQLITE_PATH="$sandbox_db_dir/movies.db"
npm run dev
```

Open http://localhost:3456. To verify a production build, run `npm run build`
and then `npm start` using the same isolated path. Builds need access to the
Google font assets. Run `npm test`, `npm run lint`, and
`npx tsc --noEmit --incremental false` before committing. Tests must create
their own SQLite fixture paths and must never use the existing collection.

The pre-V2.1 ESLint baseline is four errors and two warnings: library and movie
detail effect diagnostics, a movie detail effect dependency and internal
navigation warning, a scan workspace internal link error, and an OMDb
`prefer-const` error. Changes should introduce no new diagnostics.

## SQLite backup and recovery

Before deploying a schema change, use SQLite's online backup command. It
captures committed data in the WAL. Choose a fresh destination outside the
collection directory and substitute the actual database and backup paths:

```sh
sqlite3 -readonly /absolute/path/to/movies.db ".backup '/absolute/path/to/backup.db'"
sqlite3 -readonly /absolute/path/to/backup.db "PRAGMA integrity_check; PRAGMA foreign_key_check;"
```

Expect `ok` and no foreign key rows. Rehearse restoration by copying the
backup to a new temporary directory, starting the app with `SQLITE_PATH`
pointing to that copy, and checking representative records and relationships.
For live recovery, stop every process using the database. Move the original
database and any `-wal` and `-shm` files together to a recovery directory.
Copy the verified snapshot to the original database path, verify integrity
and foreign keys again, then restart. Retain the archived files until the
restored catalog has been verified.
