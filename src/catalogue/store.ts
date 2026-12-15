import type { CatalogueDb } from "./db.js";

export interface CatalogueFile {
  path: string;
  size: number;
}

export interface CatalogueItem {
  /** 40-char hex info hash. */
  infoHash: string;
  name: string;
  /** Unix ms when the metadata was fetched and verified. */
  addedAt: number;
  /** File list; defaults to [] for entries stored before it existed. */
  files?: CatalogueFile[];
  /** Sum of file sizes; defaults to 0. */
  totalSize?: number;
  /** Unix ms of the first sighting; defaults to addedAt. */
  firstSeen?: number;
  /** Unix ms of the most recent sighting; defaults to addedAt. */
  lastSeen?: number;
}

export interface CatalogueStore {
  /** Whether the catalogue already has this info hash. */
  has(infoHash: string): boolean;
  /** Save a verified torrent. Returns false if it was already stored. */
  add(item: CatalogueItem): boolean;
  /** Number of torrents in the catalogue. */
  count(): number;
  /** The full row for an info hash, or undefined if not stored. */
  get(infoHash: string): CatalogueItem | undefined;
  /** All rows, in info-hash order. */
  all(): CatalogueItem[];
  /** Delete a row. Returns false if it wasn't stored. */
  remove(infoHash: string): boolean;
  /**
   * Record fresh sightings: set last_seen to `at` for every stored hash
   * in `infoHashes` (unknown hashes are ignored). One transaction.
   * Returns how many rows changed.
   */
  touch(infoHashes: Iterable<string>, at: number): number;
  /**
   * Up to `limit` hashes last seen before `before`, oldest first: the
   * candidates for a freshness recheck.
   */
  staleSince(
    before: number,
    limit: number,
  ): Array<{
    infoHash: string;
    lastSeen: number;
  }>;
}

interface CatalogueRow {
  info_hash: string;
  name: string;
  added_at: number;
  files: string | null;
  total_size: number | null;
  first_seen: number | null;
  last_seen: number | null;
}

const COLUMNS =
  "info_hash, name, added_at, files, total_size, first_seen, last_seen";

function rowToItem(row: CatalogueRow): CatalogueItem {
  const addedAt = row.added_at;
  return {
    infoHash: row.info_hash,
    name: row.name,
    addedAt,
    files: row.files ? (JSON.parse(row.files) as CatalogueFile[]) : [],
    totalSize: row.total_size ?? 0,
    firstSeen: row.first_seen ?? addedAt,
    lastSeen: row.last_seen ?? addedAt,
  };
}

export function createStore(db: CatalogueDb): CatalogueStore {
  const hasStmt = db
    .prepare<[string], 1>("SELECT 1 FROM catalogue WHERE info_hash = ?")
    .pluck();
  const addStmt = db.prepare<
    [string, string, number, string, number, number, number]
  >(
    "INSERT OR IGNORE INTO catalogue (info_hash, name, added_at, files, total_size, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  const countStmt = db
    .prepare<[], number>("SELECT COUNT(*) FROM catalogue")
    .pluck();
  const getStmt = db.prepare<[string], CatalogueRow>(
    `SELECT ${COLUMNS} FROM catalogue WHERE info_hash = ?`,
  );
  const allStmt = db.prepare<[], CatalogueRow>(
    `SELECT ${COLUMNS} FROM catalogue ORDER BY info_hash`,
  );
  const removeStmt = db.prepare<[string]>(
    "DELETE FROM catalogue WHERE info_hash = ?",
  );
  // Never move last_seen backwards (a recheck result can arrive after a
  // newer sighting).
  const touchStmt = db.prepare<[number, string, number]>(
    "UPDATE catalogue SET last_seen = ? WHERE info_hash = ? AND last_seen < ?",
  );
  const touchAll = db.transaction((hashes: Iterable<string>, at: number) => {
    let changed = 0;
    for (const hash of hashes) {
      changed += touchStmt.run(at, hash.toLowerCase(), at).changes;
    }
    return changed;
  });
  const staleStmt = db.prepare<
    [number, number],
    { info_hash: string; last_seen: number }
  >(
    `SELECT info_hash, last_seen FROM catalogue
     WHERE last_seen < ? ORDER BY last_seen LIMIT ?`,
  );

  return {
    has: (infoHash) => hasStmt.get(infoHash.toLowerCase()) !== undefined,
    add: ({
      infoHash,
      name,
      addedAt,
      files = [],
      totalSize = 0,
      firstSeen = addedAt,
      lastSeen = addedAt,
    }) =>
      addStmt.run(
        infoHash.toLowerCase(),
        name,
        addedAt,
        JSON.stringify(files),
        totalSize,
        firstSeen,
        lastSeen,
      ).changes > 0,
    count: () => countStmt.get() ?? 0,
    get: (infoHash) => {
      const row = getStmt.get(infoHash.toLowerCase());
      return row === undefined ? undefined : rowToItem(row);
    },
    all: () => allStmt.all().map(rowToItem),
    remove: (infoHash) => removeStmt.run(infoHash.toLowerCase()).changes > 0,
    touch: (infoHashes, at) => touchAll(infoHashes, at),
    staleSince: (before, limit) =>
      staleStmt
        .all(before, limit)
        .map((r) => ({ infoHash: r.info_hash, lastSeen: r.last_seen })),
  };
}
