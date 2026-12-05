import type { CatalogueDb } from "./db.js";
import { createStore, type CatalogueItem } from "./store.js";

export interface SearchResult {
  infoHash: string;
  name: string;
  totalSize: number;
  /** Number of query tokens this entry matched. */
  matched: number;
}

/**
 * Lowercase, split on non-alphanumeric characters, drop empties, dedupe.
 * Numbers are kept as tokens ("24.04" -> "24", "04").
 */
export function tokenize(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean),
    ),
  ];
}

/**
 * Index one catalogue entry: one (token, info_hash) row per distinct
 * token in the torrent NAME only (file paths are not indexed in v1).
 * INSERT OR IGNORE makes reindexing idempotent.
 */
export function indexEntry(db: CatalogueDb, item: CatalogueItem): void {
  const stmt = db.prepare<[string, string]>(
    "INSERT OR IGNORE INTO keyword_index (token, info_hash) VALUES (?, ?)",
  );
  const insert = db.transaction((tokens: string[]) => {
    for (const token of tokens) {
      stmt.run(token, item.infoHash.toLowerCase());
    }
  });
  insert(tokenize(item.name));
}

/** Index every row in the catalogue. Idempotent: re-running changes nothing. */
export function buildIndex(db: CatalogueDb): void {
  for (const item of createStore(db).all()) indexEntry(db, item);
}

/**
 * Keyword search over the catalogue. AND across tokens: an entry must
 * contain every query token. Ranked by number of matching tokens desc,
 * then name asc for determinism. With AND semantics every returned entry
 * matches all tokens, so the ranking is effectively name order.
 */
export function search(db: CatalogueDb, query: string): SearchResult[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];

  const placeholders = tokens.map(() => "?").join(", ");
  const rows = db
    .prepare<[...string[], number], SearchRow>(
      `SELECT c.info_hash, c.name, c.total_size, COUNT(*) AS matched
       FROM keyword_index k
       JOIN catalogue c ON c.info_hash = k.info_hash
       WHERE k.token IN (${placeholders})
       GROUP BY c.info_hash, c.name, c.total_size
       HAVING matched = ?
       ORDER BY matched DESC, c.name ASC`,
    )
    .all(...tokens, tokens.length);
  return rows.map((row) => ({
    infoHash: row.info_hash,
    name: row.name,
    totalSize: row.total_size,
    matched: row.matched,
  }));
}

interface SearchRow {
  info_hash: string;
  name: string;
  total_size: number;
  matched: number;
}
