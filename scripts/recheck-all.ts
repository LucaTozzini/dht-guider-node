// Stale-entry rate of a whole catalogue: one get_peers lookup per entry.
//
// Usage: npx tsx scripts/recheck-all.ts [dbFile] [concurrency]
// Defaults: data/catalogue.db, 16 lookups at a time.
//
// Read-only: the catalogue is opened with readonly: true and nothing is
// removed; this measures what the crawler's freshness rechecks would
// find, all at once. Entries with no peers on the first pass get a second
// lookup, since a single lookup can miss peers that are there. Prints a
// JSON summary, including the rate by entry age.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type DHT from "bittorrent-dht";
import Database from "better-sqlite3";
import PQueue from "p-queue";
import { findPeers, startNode } from "../src/dht/node.js";

const DB_FILE = process.argv[2] ?? "data/catalogue.db";
const CONCURRENCY = Number(process.argv[3] ?? 16);
const UDP_PORT = 50500;
const DAY = 24 * 60 * 60 * 1000;

const db = new Database(DB_FILE, { readonly: true });
const rows = db.prepare("SELECT info_hash, added_at FROM catalogue").all() as {
  info_hash: string;
  added_at: number;
}[];
db.close();

const tmp = await mkdtemp(join(tmpdir(), "recheck-all-"));
const dht: DHT = await startNode({
  port: UDP_PORT,
  stateFile: join(tmp, "state.json"),
});

async function pass(hashes: string[]): Promise<Set<string>> {
  const alive = new Set<string>();
  const queue = new PQueue({ concurrency: CONCURRENCY });
  let done = 0;
  for (const h of hashes) {
    void queue.add(async () => {
      const peers = await findPeers(dht, Buffer.from(h, "hex"), {
        timeoutMs: 10_000,
        maxPeers: 1,
      });
      if (peers.length > 0) alive.add(h);
      if (++done % 100 === 0) {
        console.log(`  ${done}/${hashes.length}, ${alive.size} with peers`);
      }
    });
  }
  await queue.onIdle();
  return alive;
}

const started = Date.now();
console.log(`Rechecking ${rows.length} entries from ${DB_FILE}`);
const first = await pass(rows.map((r) => r.info_hash));
const misses = rows.map((r) => r.info_hash).filter((h) => !first.has(h));
console.log(`Second pass over ${misses.length} entries with no peers`);
const second = await pass(misses);
await new Promise<void>((resolve) => dht.destroy(() => resolve()));
await rm(tmp, { recursive: true, force: true });

const alive = new Set([...first, ...second]);
const byAge = new Map<string, { total: number; noPeers: number }>();
for (const r of rows) {
  const days = Math.floor((started - r.added_at) / DAY);
  const bucket = days < 7 ? "<7 days" : days < 14 ? "7-13 days" : ">=14 days";
  const b = byAge.get(bucket) ?? { total: 0, noPeers: 0 };
  b.total++;
  if (!alive.has(r.info_hash)) b.noPeers++;
  byAge.set(bucket, b);
}
const rate = (n: number, d: number) => (d ? Number((n / d).toFixed(3)) : null);
const summary = {
  dbFile: DB_FILE,
  checkedAt: new Date(started).toISOString(),
  entries: rows.length,
  peersFirstPass: first.size,
  peersSecondPass: second.size,
  withPeers: alive.size,
  noPeers: rows.length - alive.size,
  staleRate: rate(rows.length - alive.size, rows.length),
  byAge: Object.fromEntries(
    [...byAge].map(([k, v]) => [
      k,
      { ...v, staleRate: rate(v.noPeers, v.total) },
    ]),
  ),
  minutes: Number(((Date.now() - started) / 60_000).toFixed(1)),
};
console.log("--- SUMMARY JSON ---");
console.log(JSON.stringify(summary, null, 2));
process.exit(0);
