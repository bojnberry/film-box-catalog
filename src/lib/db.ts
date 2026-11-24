import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

const defaultPath = path.join(process.cwd(), "data", "movies.db");

function resolveDbPath() {
  return process.env.SQLITE_PATH?.trim() || defaultPath;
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
      created_at INTEGER NOT NULL
    );
  `);

  const columns = sqlite
    .prepare(`PRAGMA table_info(movies)`)
    .all() as { name: string }[];
  const names = new Set(columns.map((c) => c.name));

  if (!names.has("format")) {
    // Rebuild so we can drop the old unique-on-title-only constraint
    sqlite.exec(`
      ALTER TABLE movies RENAME TO movies_legacy;
      CREATE TABLE movies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        normalized_title TEXT NOT NULL,
        format TEXT NOT NULL DEFAULT 'unknown'
          CHECK (format IN ('dvd', 'bluray', 'vhs', 'unknown')),
        source TEXT NOT NULL CHECK (source IN ('scan', 'manual')),
        created_at INTEGER NOT NULL
      );
      INSERT INTO movies (id, title, normalized_title, format, source, created_at)
      SELECT id, title, normalized_title, 'unknown', source, created_at
      FROM movies_legacy;
      DROP TABLE movies_legacy;
    `);
  }

  sqlite.exec(`
    DROP INDEX IF EXISTS movies_title_idx;
    CREATE INDEX IF NOT EXISTS movies_title_idx ON movies (title);
    CREATE UNIQUE INDEX IF NOT EXISTS movies_title_format_uidx
      ON movies (normalized_title, format);
  `);
}

function createConnection() {
  const dbPath = resolveDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  migrate(sqlite);

  return drizzle(sqlite, { schema });
}

export type AppDb = ReturnType<typeof createConnection>;

const globalForDb = globalThis as unknown as { __movieBoxDb?: AppDb };

export function getDb(): AppDb {
  if (!globalForDb.__movieBoxDb) {
    globalForDb.__movieBoxDb = createConnection();
  }
  return globalForDb.__movieBoxDb;
}
