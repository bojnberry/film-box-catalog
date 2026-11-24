import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const movies = sqliteTable(
  "movies",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    normalizedTitle: text("normalized_title").notNull(),
    format: text("format", {
      enum: ["dvd", "bluray", "vhs", "unknown"],
    })
      .notNull()
      .default("unknown"),
    source: text("source", { enum: ["scan", "manual"] }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("movies_title_format_uidx").on(
      table.normalizedTitle,
      table.format,
    ),
  ],
);

export type Movie = typeof movies.$inferSelect;
export type NewMovie = typeof movies.$inferInsert;
