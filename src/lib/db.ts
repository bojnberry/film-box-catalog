import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { EDITION_FIELDS } from "./edition";
import * as schema from "./schema";

const defaultPath = path.join(process.cwd(), "data", "movies.db");

function resolveDbPath() {
  return process.env.SQLITE_PATH?.trim() || defaultPath;
}

function columnNames(
  sqlite: InstanceType<typeof Database>,
  table: string,
): Set<string> {
  const columns = sqlite.prepare(`PRAGMA table_info(${table})`).all() as {
    name: string;
  }[];
  return new Set(columns.map((c) => c.name));
}

function migrate(sqlite: InstanceType<typeof Database>) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS movies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      normalized_title TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'unknown'
        CHECK (format IN ('dvd', 'bluray', 'vhs', 'unknown')),
      source TEXT NOT NULL CHECK (source IN ('scan', 'manual')),
      watched INTEGER NOT NULL DEFAULT 0,
      watched_at INTEGER,
      imdb_id TEXT,
      year TEXT,
      created_at INTEGER NOT NULL
    );
  `);

  const names = columnNames(sqlite, "movies");

  if (!names.has("format")) {
    sqlite.exec(`
      ALTER TABLE movies ADD COLUMN format TEXT NOT NULL DEFAULT 'unknown'
        CHECK (format IN ('dvd', 'bluray', 'vhs', 'unknown'));
    `);
  }

  const afterFormat = columnNames(sqlite, "movies");
  if (!afterFormat.has("watched")) {
    sqlite.exec(`ALTER TABLE movies ADD COLUMN watched INTEGER NOT NULL DEFAULT 0`);
  }
  if (!afterFormat.has("watched_at")) {
    sqlite.exec(`ALTER TABLE movies ADD COLUMN watched_at INTEGER`);
  }
  if (!afterFormat.has("imdb_id")) {
    sqlite.exec(`ALTER TABLE movies ADD COLUMN imdb_id TEXT`);
  }
  if (!afterFormat.has("year")) {
    sqlite.exec(`ALTER TABLE movies ADD COLUMN year TEXT`);
  }

  if (!afterFormat.has("case_id")) sqlite.exec("ALTER TABLE movies ADD COLUMN case_id TEXT");
  if (!afterFormat.has("disposition")) sqlite.exec(`
    ALTER TABLE movies ADD COLUMN disposition TEXT NOT NULL DEFAULT 'undecided'
      CHECK (disposition IN ('undecided', 'keep', 'sell'));
  `);
  for (const [, column] of EDITION_FIELDS) {
    if (!afterFormat.has(column)) sqlite.exec(`ALTER TABLE movies ADD COLUMN ${column} TEXT`);
  }

  sqlite.exec(`
    CREATE INDEX IF NOT EXISTS movies_case_idx ON movies(case_id);
    CREATE TRIGGER IF NOT EXISTS sync_case_details
    AFTER UPDATE OF format, distributor, edition_name, barcode, catalogue_number, region, edition_notes ON movies
    WHEN NEW.case_id IS NOT NULL AND (
      OLD.format IS NOT NEW.format OR OLD.distributor IS NOT NEW.distributor OR
      OLD.edition_name IS NOT NEW.edition_name OR OLD.barcode IS NOT NEW.barcode OR
      OLD.catalogue_number IS NOT NEW.catalogue_number OR OLD.region IS NOT NEW.region OR
      OLD.edition_notes IS NOT NEW.edition_notes
    )
    BEGIN
      UPDATE movies SET format=NEW.format, distributor=NEW.distributor, edition_name=NEW.edition_name,
        barcode=NEW.barcode, catalogue_number=NEW.catalogue_number, region=NEW.region,
        edition_notes=NEW.edition_notes WHERE case_id=NEW.case_id AND id<>NEW.id;
    END;
    CREATE TRIGGER IF NOT EXISTS sync_case_disposition
    AFTER UPDATE OF disposition ON movies
    WHEN NEW.case_id IS NOT NULL AND OLD.disposition IS NOT NEW.disposition
    BEGIN
      UPDATE movies SET disposition=NEW.disposition WHERE case_id=NEW.case_id AND id<>NEW.id;
    END;
    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sold_at INTEGER NOT NULL,
      proceeds_cents INTEGER NOT NULL CHECK (proceeds_cents BETWEEN 1 AND 999999999),
      case_count INTEGER NOT NULL CHECK (case_count > 0),
      film_count INTEGER NOT NULL CHECK (film_count >= case_count),
      titles TEXT NOT NULL,
      archive_csv TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tmdb_cast (
      imdb_id TEXT PRIMARY KEY NOT NULL,
      people TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS film_credits (
      imdb_id TEXT PRIMARY KEY NOT NULL,
      actors TEXT NOT NULL,
      directors TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS genres (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      normalized_name TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS movie_genres (
      movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
      genre_id INTEGER NOT NULL REFERENCES genres(id) ON DELETE CASCADE,
      PRIMARY KEY (movie_id, genre_id)
    );
    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      normalized_name TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS movie_tags (
      movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY (movie_id, tag_id)
    );

    DROP INDEX IF EXISTS movies_title_format_uidx;
    CREATE INDEX IF NOT EXISTS movies_title_idx ON movies (title);
    CREATE INDEX IF NOT EXISTS movies_title_format_idx
      ON movies (normalized_title, format);
  `);
}

// A Next.js hot reload can retain the old connection across schema upgrades.
const schemaRevision = 5;

const globalForDb = globalThis as unknown as {
  __movieBoxDatabase?: {
    path: string;
    schemaRevision: number;
    sqlite: InstanceType<typeof Database>;
    db: ReturnType<typeof drizzle<typeof schema>>;
  };
};

export function getDb() {
  const dbPath = resolveDbPath();
  const cached = globalForDb.__movieBoxDatabase;
  if (cached?.path === dbPath && cached.schemaRevision === schemaRevision) return cached.db;

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  try {
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    sqlite.transaction(() => migrate(sqlite)).immediate();
    const db = drizzle(sqlite, { schema });
    cached?.sqlite.close();
    globalForDb.__movieBoxDatabase = { path: dbPath, schemaRevision, sqlite, db };
    return db;
  } catch (error) {
    sqlite.close();
    throw error;
  }
}
