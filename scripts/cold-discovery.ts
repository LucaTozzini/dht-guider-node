// How long does a brand-new client take to find guider endpoints?
//
// Usage: npx tsx scripts/cold-discovery.ts [clients]   (default 10)
//
// scripts/churn-live.ts reuses one client, which already knows the nodes
// near the guider key after its first lookup. Here every client is a new
// DHT node with no saved state: it bootstraps from the public routers,
// then does one guider lookup. Runs no guiders itself, so something must
// have announced under the guider key recently. Endpoints are not queried,
// so some may belong to guiders that have left.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findGuiders, GUIDER_KEY } from "../src/dht/discovery.js";
import { startNode } from "../src/dht/node.js";

const CLIENTS = Number(process.argv[2] ?? 10);
const UDP_BASE = 50600;

const tmp = await mkdtemp(join(tmpdir(), "cold-discovery-"));
const rows = [];
for (let i = 0; i < CLIENTS; i++) {
  const t0 = performance.now();
  const dht = await startNode({
    port: UDP_BASE + i,
    stateFile: join(tmp, `${i}.json`),
  });
  const bootstrapMs = Math.round(performance.now() - t0);

  const t1 = performance.now();
  let firstMs: number | null = null;
  dht.on("peer", (_peer, key) => {
    if (firstMs === null && key.equals(GUIDER_KEY)) {
      firstMs = Math.round(performance.now() - t1);
    }
  });
  const found = await findGuiders(dht, { timeoutMs: 20_000, maxPeers: 1000 });
  const row = {
    client: i + 1,
    bootstrapMs,
    firstMs,
    lookupMs: Math.round(performance.now() - t1),
    found: found.length,
  };
  rows.push(row);
  console.log(JSON.stringify(row));
  await new Promise<void>((resolve) => dht.destroy(() => resolve()));
}
await rm(tmp, { recursive: true, force: true });

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
const firsts = rows.flatMap((r) => (r.firstMs === null ? [] : [r.firstMs]));
console.log("--- SUMMARY JSON ---");
console.log(
  JSON.stringify(
    {
      clients: rows.length,
      foundAny: firsts.length,
      medianBootstrapMs: median(rows.map((r) => r.bootstrapMs)),
      medianFirstMs: firsts.length ? median(firsts) : null,
      maxFirstMs: firsts.length ? Math.max(...firsts) : null,
      medianLookupMs: median(rows.map((r) => r.lookupMs)),
    },
    null,
    2,
  ),
);
process.exit(0);
