import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";

export type CatalogueDb = Database.Database;

// Kept inline rather than in a .sql file so `tsc` builds don't need to
// copy assets into dist/.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS catalogue (
    info_hash TEXT    PRIMARY KEY,  -- 40-char lowercase hex SHA-1 of the info dict
    name      TEXT    NOT NULL,     -- file name (single-file) or top-level folder (multi-file)
    added_at  INTEGER NOT NULL      -- unix ms when the metadata was fetched and verified
  ) STRICT, WITHOUT ROWID;
`;

// Inverted index for keyword search: one row per (token, torrent) pair.
// No FTS5 — plain table, AND queries over tokens, ranked in the query.
const KEYWORD_INDEX_SCHEMA = `
  CREATE TABLE IF NOT EXISTS keyword_index (
    token     TEXT NOT NULL,
    info_hash TEXT NOT NULL,
    PRIMARY KEY (token, info_hash)
  ) WITHOUT ROWID;
`;

/**
 * Open (or create) the catalogue database and apply the schema.
 * Pass ":memory:" for a throwaway database, e.g. in tests.
 */
export function openCatalogue(file: string): CatalogueDb {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });

  const db = new Database(file);
  // WAL lets the crawler keep writing while another process (a stats
  // script, the sqlite3 CLI) reads the same file.
  db.pragma("journal_mode = WAL");
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/**
 * Columns / tables added after the first schema version. Idempotent: each
 * step checks whether it is already applied, so opening an existing
 * database (e.g. from the crawler on Luca's machine) never fails or
 * duplicates anything.
 */
function migrate(db: CatalogueDb): void {
  const existing = new Set(
    db
      .prepare("PRAGMA table_info(catalogue)")
      .all()
      .map((row) => (row as { name: string }).name),
  );
  const addColumn = (name: string, definition: string) => {
    if (!existing.has(name)) {
      db.exec(`ALTER TABLE catalogue ADD COLUMN ${definition}`);
    }
  };
  // files is a JSON array of {path, size}; total_size is its sum.
  addColumn("files", "files TEXT");
  addColumn("total_size", "total_size INTEGER NOT NULL DEFAULT 0");
  addColumn("first_seen", "first_seen INTEGER");
  addColumn("last_seen", "last_seen INTEGER");
  // Rows from before the crawler wrote these: their only sighting is
  // the fetch itself.
  db.exec(
    "UPDATE catalogue SET first_seen = added_at WHERE first_seen IS NULL",
  );
  db.exec("UPDATE catalogue SET last_seen = added_at WHERE last_seen IS NULL");
  // Freshness rechecks pick the least recently seen rows.
  db.exec(
    "CREATE INDEX IF NOT EXISTS catalogue_last_seen ON catalogue (last_seen)",
  );
  db.exec(KEYWORD_INDEX_SCHEMA);
}
