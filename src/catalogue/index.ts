import type { CatalogueDb } from "./db.js";
import {
  createStore,
  type CatalogueItem,
  type CatalogueStore,
} from "./store.js";

export interface SearchResult {
  infoHash: string;
  name: string;
  totalSize: number;
  /** Number of query tokens this entry matched. */
  matched: number;
}

/**
 * Bump when tokenize() changes: ensureIndex() then rebuilds the index so
 * old rows get the new tokens (and lose ones the new tokenizer wouldn't
 * produce). Stored in SQLite's user_version.
 */
export const TOKENIZER_VERSION = 3;

/** A run of letters/digits in any script. */
const WORDS = /[\p{L}\p{N}\p{M}]+/gu;
/**
 * A run of characters from scripts written without spaces between words.
 * Script_Extensions, not Script, so the katakana long-vowel mark "ー"
 * (script Common) stays inside its word.
 */
const CJK_RUN = /([\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}]+)/u;

/**
 * NFKC-normalise, lowercase, and split into letter/digit runs in any
 * script, deduped. Numbers are kept as tokens ("24.04" -> "24", "04").
 * CJK runs have no word boundaries, so they become overlapping character
 * bigrams ("進撃の巨人" -> "進撃", "撃の", "の巨", "巨人"); a single CJK
 * character stays a token of its own. Latin or digits glued to CJK
 * ("1080P超清") are split off as their own tokens. Queries are tokenized
 * the same way, so any CJK substring of two or more characters finds
 * the name.
 */
export function tokenize(text: string): string[] {
  const tokens = new Set<string>();
  for (const [word] of text.normalize("NFKC").toLowerCase().matchAll(WORDS)) {
    // split() with a capture group alternates non-CJK and CJK parts.
    word.split(CJK_RUN).forEach((part, i) => {
      if (!part) return;
      if (i % 2 === 0) {
        tokens.add(part);
        return;
      }
      const chars = [...part];
      if (chars.length === 1) tokens.add(part);
      for (let j = 0; j + 1 < chars.length; j++) {
        tokens.add(chars[j]! + chars[j + 1]!);
      }
    });
  }
  return [...tokens];
}

/**
 * Index one catalogue entry: one (token, info_hash) row per distinct
 * token in the torrent NAME only (file paths are not indexed).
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
 * Make the index match the catalogue under the current tokenizer: a full
 * rebuild if it was built by an older tokenizer, otherwise just index any
 * rows that are missing (e.g. added by an older crawler that didn't
 * index as it went). Returns true if it rebuilt from scratch.
 */
export function ensureIndex(db: CatalogueDb): boolean {
  const version = db.pragma("user_version", { simple: true }) as number;
  if (version >= TOKENIZER_VERSION) {
    const missing = db
      .prepare<[], { info_hash: string }>(
        `SELECT info_hash FROM catalogue c
         WHERE NOT EXISTS (SELECT 1 FROM keyword_index k WHERE k.info_hash = c.info_hash)`,
      )
      .all();
    const store = createStore(db);
    for (const { info_hash } of missing) {
      const item = store.get(info_hash);
      if (item) indexEntry(db, item);
    }
    return false;
  }
  db.transaction(() => {
    db.exec("DELETE FROM keyword_index");
    buildIndex(db);
    db.pragma(`user_version = ${TOKENIZER_VERSION}`);
  })();
  return true;
}

/**
 * A store whose writes keep the keyword index in step: new rows are
 * indexed as they are added, removed rows are unindexed. This is what
 * the crawler writes through, so a running guider answers queries for
 * torrents it fetched a moment ago.
 */
export function createIndexedStore(db: CatalogueDb): CatalogueStore {
  const store = createStore(db);
  return {
    ...store,
    add(item) {
      const added = store.add(item);
      if (added) indexEntry(db, item);
      return added;
    },
    remove(infoHash) {
      const removed = store.remove(infoHash);
      if (removed) {
        db.prepare("DELETE FROM keyword_index WHERE info_hash = ?").run(
          infoHash.toLowerCase(),
        );
      }
      return removed;
    },
  };
}

/**
 * Keyword search over the catalogue. AND across tokens: an entry must
 * contain every query token. Ordered by name for determinism (with AND
 * semantics every hit matches all tokens). At most `limit` results.
 */
export function search(
  db: CatalogueDb,
  query: string,
  limit = 100,
): SearchResult[] {
  const tokens = tokenize(query);
  if (tokens.length === 0 || limit <= 0) return [];

  const placeholders = tokens.map(() => "?").join(", ");
  const rows = db
    .prepare<[...string[], number, number], SearchRow>(
      `SELECT c.info_hash, c.name, c.total_size, COUNT(*) AS matched
       FROM keyword_index k
       JOIN catalogue c ON c.info_hash = k.info_hash
       WHERE k.token IN (${placeholders})
       GROUP BY c.info_hash, c.name, c.total_size
       HAVING matched = ?
       ORDER BY matched DESC, c.name ASC
       LIMIT ?`,
    )
    .all(...tokens, tokens.length, limit);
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
