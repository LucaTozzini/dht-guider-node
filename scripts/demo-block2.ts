// Block 2 demo: catalogue -> index -> keyword queries -> local-net guider
// discovery -> remote query over TCP.
//
// Usage: npx tsx scripts/demo-block2.ts [dbFile] [query...]
// Defaults: dbFile = data/catalogue.db; queries = "ubuntu desktop",
// "ubuntu", "linux". One query per top-5 token by document frequency is
// also run, so the demo always produces usable query data whatever the
// catalogue contains. Prints human-readable steps plus a JSON summary
// block at the end (for the video data file).
//
// Reads the real catalogue only. Never writes seed data into it.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type DHT from "bittorrent-dht";
import { openCatalogue } from "../src/catalogue/db.js";
import { buildIndex, search } from "../src/catalogue/index.js";
import { createStore } from "../src/catalogue/store.js";
import { announceGuider, findGuiders } from "../src/dht/discovery.js";
import { startNode } from "../src/dht/node.js";
import { createQueryServer } from "../src/query/server.js";
import { queryGuider } from "../src/query/client.js";

// Fixed high ports for the local test net (distinct from the test suite's).
const PORT_A = 50111;
const PORT_B = 50112;
const PORT_C = 50113;

const dbFile = process.argv[2] ?? "data/catalogue.db";
const queries = process.argv.slice(3);
if (queries.length === 0) queries.push("ubuntu desktop", "ubuntu", "linux");

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function destroy(dht: DHT): Promise<void> {
  return new Promise((resolve) => dht.destroy(() => resolve()));
}

const summary: Record<string, unknown> = { dbFile };
let failed = false;

const db = openCatalogue(dbFile);
const store = createStore(db);

try {
  // 1. Catalogue.
  const count = store.count();
  console.log(`Catalogue: ${count} torrents in ${dbFile}`);
  for (const row of store.all().slice(0, 5)) {
    console.log(`  - ${row.name} (${row.totalSize} bytes)`);
  }
  summary.catalogueEntries = count;

  // 2. Index.
  const indexStart = performance.now();
  buildIndex(db);
  const indexMs = performance.now() - indexStart;
  const tokens = (
    db.prepare("SELECT COUNT(*) AS n FROM keyword_index").get() as { n: number }
  ).n;
  const distinctTokens = (
    db
      .prepare("SELECT COUNT(DISTINCT token) AS n FROM keyword_index")
      .get() as { n: number }
  ).n;
  console.log(
    `Index: ${tokens} (token, torrent) rows, ${distinctTokens} distinct tokens, built in ${indexMs.toFixed(0)} ms`,
  );
  summary.indexRows = tokens;
  summary.indexTokens = distinctTokens;
  summary.indexBuildMs = Math.round(indexMs);

  // 3. Keyword queries: the requested ones plus one per top-5 token.
  // Top tokens are filtered to real words (version numbers like "24"
  // and "04" dominate raw frequencies but make poor demo queries).
  const topTokens = (
    db
      .prepare(
        "SELECT token FROM keyword_index GROUP BY token ORDER BY COUNT(*) DESC, token ASC LIMIT 12",
      )
      .all() as { token: string }[]
  )
    .map((r) => r.token)
    .filter((t) => /[a-z]/.test(t) && t.length >= 3)
    .slice(0, 5);
  const allQueries = [...new Set([...queries, ...topTokens])];
  const queryResults: Record<string, unknown> = {};
  for (const q of allQueries) {
    const latencies: number[] = [];
    let hits: ReturnType<typeof search> = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      hits = search(db, q);
      latencies.push(performance.now() - t0);
    }
    const ms = median(latencies);
    console.log(
      `Query "${q}": ${hits.length} results in ${ms.toFixed(1)} ms (median of 3)`,
    );
    for (const hit of hits.slice(0, 3)) {
      console.log(`  - ${hit.name} (${hit.totalSize} bytes)`);
    }
    queryResults[q] = {
      count: hits.length,
      medianMs: Number(ms.toFixed(2)),
      top: hits
        .slice(0, 3)
        .map((h) => ({ name: h.name, totalSize: h.totalSize })),
    };
  }
  summary.queries = queryResults;

  // 4. Two query servers (ephemeral ports) backed by the real index, one
  // per guider. They need distinct ports: two announces of the same
  // host:port collapse into a single endpoint in the DHT's peer store.
  const index = { search: (q: string, n: number) => search(db, q, n) };
  const server = await createQueryServer(index, 0);
  const server2 = await createQueryServer(index, 0);
  console.log(
    `Query servers listening on 127.0.0.1:${server.port} and 127.0.0.1:${server2.port}`,
  );
  summary.queryServerPorts = [server.port, server2.port];

  // 5. Local test net: two guiders announce, client finds them.
  // A discovery failure must not skip the remote-query check: fall back
  // to querying the server directly and say so.
  const tmp = await mkdtemp(join(tmpdir(), "demo-block2-"));
  let nodes: DHT[] = [];
  let discovered: { host: string; port: number }[] = [];
  try {
    const a = await startNode({
      port: PORT_A,
      stateFile: join(tmp, "a.json"),
      bootstrap: false,
    });
    const b = await startNode({
      port: PORT_B,
      stateFile: join(tmp, "b.json"),
      bootstrap: [`127.0.0.1:${PORT_A}`],
    });
    const c = await startNode({
      port: PORT_C,
      stateFile: join(tmp, "c.json"),
      bootstrap: [`127.0.0.1:${PORT_A}`],
    });
    nodes = [a, b, c];
    await announceGuider(a, server.port);
    await announceGuider(b, server2.port);
    const t0 = performance.now();
    let found = await findGuiders(c, { timeoutMs: 30_000, maxPeers: 10 });
    if (found.length < 2) {
      // One retry: a 3-node net can need a second attempt.
      found = await findGuiders(c, { timeoutMs: 30_000, maxPeers: 10 });
    }
    const foundMs = performance.now() - t0;
    console.log(
      `Discovery: client found ${found.length} guider(s) in ${foundMs.toFixed(0)} ms: ${found.map((p) => `${p.host}:${p.port}`).join(", ")}`,
    );
    summary.discovery = {
      found: found.map((p) => `${p.host}:${p.port}`),
      ms: Math.round(foundMs),
    };
    discovered = found;
    if (found.length < 2) {
      console.log("DISCOVERY FAILED: expected 2 guiders");
      failed = true;
    }
  } catch (err) {
    console.log(`DISCOVERY FAILED: ${(err as Error).message}`);
    summary.discovery = { failed: (err as Error).message };
    failed = true;
  } finally {
    await Promise.all(nodes.map((d) => destroy(d)));
    await rm(tmp, { recursive: true, force: true });
  }

  // 6. Remote query: ask the discovered guider over TCP (or the server
  // directly if discovery failed).
  const target = discovered[0] ?? { host: "127.0.0.1", port: server.port };
  const via = discovered[0]
    ? "discovered guider"
    : "server directly (discovery failed)";
  // Use the first query that had local hits, so the remote query shows
  // real results whatever the catalogue contains.
  const remoteQuery =
    allQueries.find((q) => search(db, q).length > 0) ?? allQueries[0];
  const q0 = performance.now();
  const remoteHits = await queryGuider(target.host, target.port, remoteQuery);
  const remoteMs = performance.now() - q0;
  console.log(
    `Remote query "${remoteQuery}" via ${via} ${target.host}:${target.port}: ${remoteHits.length} results in ${remoteMs.toFixed(0)} ms`,
  );
  summary.remoteQuery = {
    query: remoteQuery,
    via,
    endpoint: `${target.host}:${target.port}`,
    count: remoteHits.length,
    ms: Math.round(remoteMs),
  };
  await Promise.all([server.close(), server2.close()]);
} catch (err) {
  console.error(`DEMO FAILED: ${(err as Error).message}`);
  failed = true;
} finally {
  db.close();
}

console.log("--- SUMMARY JSON ---");
console.log(JSON.stringify(summary, null, 2));
process.exit(failed ? 1 : 0);
