import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

const defaultPath = path.join(process.cwd(), "data", "movies.db");

function resolveDbPath() {
  return process.env.SQLITE_PATH?.trim() || defaultPath;
}

function createConnection() {
  const dbPath = resolveDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS movies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      normalized_title TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL CHECK (source IN ('scan', 'manual')),
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS movies_title_idx ON movies (title);
  `);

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
