import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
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
      ALTER TABLE movies RENAME TO movies_legacy;
      CREATE TABLE movies (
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
      INSERT INTO movies (id, title, normalized_title, format, source, created_at)
      SELECT id, title, normalized_title, 'unknown', source, created_at
      FROM movies_legacy;
      DROP TABLE movies_legacy;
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

  sqlite.exec(`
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

    DROP INDEX IF EXISTS movies_title_idx;
    CREATE INDEX IF NOT EXISTS movies_title_idx ON movies (title);
    CREATE UNIQUE INDEX IF NOT EXISTS movies_title_format_uidx
      ON movies (normalized_title, format);
  `);
}

const globalForDb = globalThis as unknown as {
  __movieBoxDb?: ReturnType<typeof drizzle>;
  __movieBoxSqlite?: InstanceType<typeof Database>;
};

export function getDb() {
  if (!globalForDb.__movieBoxDb || !globalForDb.__movieBoxSqlite) {
    const dbPath = resolveDbPath();
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const sqlite = new Database(dbPath);
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    migrate(sqlite);
    globalForDb.__movieBoxSqlite = sqlite;
    globalForDb.__movieBoxDb = drizzle(sqlite, { schema });
  } else {
    // Re-apply idempotent migrations after hot reload / schema updates
    migrate(globalForDb.__movieBoxSqlite);
  }
  return globalForDb.__movieBoxDb;
}
