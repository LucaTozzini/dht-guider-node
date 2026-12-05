import { readFileSync } from "node:fs";
import type { CatalogueDb } from "./db.js";
import { createStore, type CatalogueFile } from "./store.js";

export interface SeedEntry {
  infoHash: string;
  name: string;
  files: CatalogueFile[];
  totalSize: number;
}

/**
 * Load a JSONL seed file (one torrent per line) into the catalogue.
 * Returns the number of entries actually inserted (duplicates skipped).
 * Tests and demo only — never run against the real catalogue.
 */
export function loadSeedFile(db: CatalogueDb, path: string): number {
  const store = createStore(db);
  const now = Date.now();
  let inserted = 0;
  for (const line of readFileSync(path, "utf-8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const entry = JSON.parse(trimmed) as SeedEntry;
    if (
      store.add({
        infoHash: entry.infoHash,
        name: entry.name,
        addedAt: now,
        files: entry.files ?? [],
        totalSize: entry.totalSize ?? 0,
        firstSeen: now,
        lastSeen: now,
      })
    ) {
      inserted++;
    }
  }
  return inserted;
}
