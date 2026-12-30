import { getSqlite } from "./db";
import { auditChoices, isOmdbConfigured, lookupImdbById, OmdbUnavailable } from "./imdb";
import { physicalTitle } from "./normalize";
import { saveCredits } from "./credits";
import { getMovie, patchMovie, setMovieGenres } from "./movies";

const client = getSqlite;
type Settings = { enabled: number; audit: number; next_at: number; message: string; day: string; used: number };
type Item = { id: number; title: string; link: string; year: string | null; format: string; kind: string };
const today = () => new Date().toISOString().slice(0, 10);
const daily = 200;
function settings() {
  return client().prepare("SELECT * FROM omdb_settings").get() as Settings;
}

const pending = `
  SELECT m.id,m.title,coalesce(m.imdb_id,'') link,m.year,m.format,k.kind
  FROM movies m CROSS JOIN (SELECT 'fill' kind UNION ALL SELECT 'check') k
  LEFT JOIN omdb_progress p ON p.movie_id=m.id AND p.kind=k.kind
    AND p.title=m.title AND p.link=coalesce(m.imdb_id,'')
  WHERE p.movie_id IS NULL AND (
    (k.kind='fill' AND m.imdb_id IS NOT NULL AND (
       m.year IS NULL OR NOT EXISTS(SELECT 1 FROM movie_genres g WHERE g.movie_id=m.id)
       OR NOT EXISTS(SELECT 1 FROM film_credits c WHERE c.imdb_id=m.imdb_id)))
    OR (k.kind='check' AND (m.imdb_id IS NULL OR (?=1 AND m.source='scan')))
  )`;

export function dashboard() {
  const s = settings();
  const db = client();
  const counts = db.prepare("SELECT count(*) n FROM (" + pending + ")").get(s.audit) as { n: number };
  const flags = db.prepare(`SELECT m.id,m.title,m.year,m.format,p.link,p.kind,p.reason,p.choices
    FROM omdb_progress p JOIN movies m ON m.id=p.movie_id
    WHERE p.reason<>'' AND p.title=m.title AND p.link=coalesce(m.imdb_id,'')
    ORDER BY m.title,m.id`).all() as (Item & { reason: string; choices: string })[];
  return { ...s, configured: isOmdbConfigured(), used: s.day === today() ? s.used : 0, daily,
    pending: counts.n, flags: flags.map(row => ({ ...row, choices: JSON.parse(row.choices) })) };
}

function record(item: Item, reason = "", choices: unknown[] = []) {
  client().prepare("INSERT OR REPLACE INTO omdb_progress(movie_id,kind,title,link,reason,choices) VALUES(?,?,?,?,?,?)")
    .run(item.id,item.kind,item.title,item.link,reason,JSON.stringify(choices));
}

function same(item: Item) {
  const row = getMovie(item.id);
  return row && row.title === item.title && (row.imdbId ?? "") === item.link && row.year === item.year ? row : null;
}

export async function step() {
  if (!isOmdbConfigured()) return;
  const db = client();
  const item = db.transaction(() => {
    const s = settings();
    if (!s.enabled || s.next_at > Date.now()) return;
    const used = s.day === today() ? s.used : 0;
    if (used >= daily) return;
    const job = db.prepare(pending + " ORDER BY k.kind DESC,m.id LIMIT 1").get(s.audit) as Item | undefined;
    if (!job) return;
    db.prepare("UPDATE omdb_settings SET next_at=?,day=?,used=?,message=''").run(Date.now()+15000,today(),used+1);
    return job;
  }).immediate();
  if (!item) return;
  try {
    if (item.kind === "fill") {
      const info = await lookupImdbById(item.link);
      client().transaction(() => {
        const row = same(item);
        if (!row || !settings().enabled) return;
        if (!info) return record(item, "IMDb ID could not be verified");
        if (row.year && info.year && row.year !== info.year) return record(item, "Year differs from OMDb (" + info.year + ")");
        if (!row.year && info.year) client().prepare("UPDATE movies SET year=? WHERE id=?").run(info.year,item.id);
        if (!row.genres.length && info.genres.length) setMovieGenres(row.id,info.genres);
        if (!client().prepare("SELECT 1 FROM film_credits WHERE imdb_id=?").get(item.link)) saveCredits(info);
        record(item);
      }).immediate();
    } else {
      const choices = await auditChoices(physicalTitle(item.title).base);
      client().transaction(() => {
        if (!same(item) || !settings().enabled || (item.link && !settings().audit)) return;
        const reason = !item.link ? "No IMDb link" : !choices.some(x => x.id === item.link)
          ? "Current ID absent from first exact-title results" : choices.length > 1 ? "Multiple versions" : "";
        record(item, reason, choices);
      }).immediate();
    }
  } catch (err) {
    const message = err instanceof OmdbUnavailable ? err.message : "Lookup interrupted.";
    const wait = /limit|key/i.test(message) ? 3600000 : 300000;
    client().prepare("UPDATE omdb_settings SET next_at=?,message=?").run(Date.now()+wait,message);
  }
}

export function configure(action: string) {
  if (action === "pause") client().prepare("UPDATE omdb_settings SET enabled=0").run();
  else if (action === "start" || action === "audit") {
    client().prepare("UPDATE omdb_settings SET enabled=1,audit=max(audit,?)").run(action === "audit" ? 1 : 0);
  } else throw new Error("Unknown action");
}

export async function decide(item: Item, replacement: string | null) {
  const info = replacement ? await lookupImdbById(replacement) : null;
  if (replacement && !info) throw new Error("IMDb lookup failed");
  client().transaction(() => {
    if (!same(item) || !client().prepare("SELECT 1 FROM omdb_progress WHERE movie_id=? AND kind=? AND reason<>'' AND title=? AND link=?")
      .get(item.id,item.kind,item.title,item.link)) throw new Error("Stale review");
    if (info) {
      if (!patchMovie(item.id,{ imdbId: info.imdbId },undefined,info)) throw new Error("Change failed");
      client().prepare("DELETE FROM omdb_progress WHERE movie_id=?").run(item.id);
      record({ ...item, link: info.imdbId, kind: "check" });
    } else record(item);
  }).immediate();
}

export function startWorker() {
  const host = globalThis as typeof globalThis & { omdbTimer?: NodeJS.Timeout };
  if (host.omdbTimer) clearInterval(host.omdbTimer);
  host.omdbTimer = setInterval(() => {
    void step().catch(() => console.error("OMDb queue could not run. Check the database."));
  }, 20000);
  host.omdbTimer.unref();
}
