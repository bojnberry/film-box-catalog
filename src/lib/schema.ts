import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const movies = sqliteTable(
  "movies",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    caseId: text("case_id"),
    disposition: text("disposition", { enum: ["undecided", "keep", "sell"] }).notNull().default("undecided"),
    title: text("title").notNull(),
    normalizedTitle: text("normalized_title").notNull(),
    format: text("format", {
      enum: ["dvd", "bluray", "vhs", "unknown"],
    })
      .notNull()
      .default("unknown"),
    source: text("source", { enum: ["scan", "manual"] }).notNull(),
    watched: integer("watched", { mode: "boolean" }).notNull().default(false),
    watchedAt: integer("watched_at", { mode: "timestamp_ms" }),
    imdbId: text("imdb_id"),
    year: text("year"),
    distributor: text("distributor"),
    editionName: text("edition_name"),
    barcode: text("barcode"),
    catalogueNumber: text("catalogue_number"),
    region: text("region"),
    editionNotes: text("edition_notes"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("movies_title_format_idx").on(
      table.normalizedTitle,
      table.format,
    ),
  ],
);

// A sale is one actual transaction, possibly containing multiple physical cases.
export const sales = sqliteTable("sales", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  soldAt: integer("sold_at", { mode: "timestamp_ms" }).notNull(),
  proceedsCents: integer("proceeds_cents").notNull(),
  caseCount: integer("case_count").notNull(),
  filmCount: integer("film_count").notNull(),
  titles: text("titles").notNull(),
  archiveCsv: text("archive_csv").notNull(),
});

export const filmCredits = sqliteTable("film_credits", {
  imdbId: text("imdb_id").primaryKey(),
  actors: text("actors", { mode: "json" }).$type<string[]>().notNull(),
  directors: text("directors", { mode: "json" }).$type<string[]>().notNull(),
});

export const genres = sqliteTable(
  "genres",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
  },
  (table) => [uniqueIndex("genres_normalized_uidx").on(table.normalizedName)],
);

export const movieGenres = sqliteTable(
  "movie_genres",
  {
    movieId: integer("movie_id")
      .notNull()
      .references(() => movies.id, { onDelete: "cascade" }),
    genreId: integer("genre_id")
      .notNull()
      .references(() => genres.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.movieId, table.genreId] })],
);

export const tags = sqliteTable(
  "tags",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
  },
  (table) => [uniqueIndex("tags_normalized_uidx").on(table.normalizedName)],
);

export const movieTags = sqliteTable(
  "movie_tags",
  {
    movieId: integer("movie_id")
      .notNull()
      .references(() => movies.id, { onDelete: "cascade" }),
    tagId: integer("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.movieId, table.tagId] })],
);

export type Movie = typeof movies.$inferSelect;
export type NewMovie = typeof movies.$inferInsert;
export type Genre = typeof genres.$inferSelect;
export type Tag = typeof tags.$inferSelect;

export const tmdbCast = sqliteTable("tmdb_cast", {
  imdbId: text("imdb_id").primaryKey(),
  people: text("people", { mode: "json" }).$type<{ name: string; gender: number }[]>().notNull(),
});
