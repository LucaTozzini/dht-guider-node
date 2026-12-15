// Churn test on the real Mainline DHT.
//
// Usage: npx tsx scripts/churn-live.ts [rounds] [roundSeconds] [meanLifetimeMin] [dbFile] [slots] [outFile]
// Defaults: 20 rounds of 60 s, mean guider lifetime 10 min,
// dbFile = data/catalogue.db (falls back to the test seed if missing),
// 3 guider slots, outFile = churn-live-results.md in simulation/.
//
// Runs SLOTS guiders and one client in this process, each a separate DHT
// node bootstrapped from the public Mainline routers. Guiders serve the
// catalogue over TCP and announce under the guider key; the client finds
// them with an ordinary get_peers lookup, exactly as a real client would.
//
// Each round, every online guider leaves with probability
// 1 - exp(-round / meanLifetime) (its DHT node is destroyed and its
// query server closed, without warning, as a crashed guider would), and
// every empty slot is refilled with probability 1 - exp(-round / 2 min)
// by a brand-new guider (new node ID, new ports). Then the client runs
// one discovery lookup and queries what it found.
//
// Measured per round, against the ground truth this script knows:
//   - discovery latency and recall (online guiders found / online),
//   - stale endpoints: guiders returned by the DHT that already left,
//   - whether a query to the endpoints in the order returned gets an
//     answer, and how many dead endpoints were tried first.
// Writes simulation/churn-live-results.md and prints a JSON summary.
//
// Only endpoints this run announced are queried. Anything else under the
// guider key (other guiders, announces left over from earlier runs) is
// counted as "other" and skipped, so it can neither answer a query nor
// count as a dead endpoint. A lookup before the first guider starts
// records what was already there. For a clean run, stop any crawler that
// is announcing as a guider first.
//
// Queries go to 127.0.0.1:<announced port>. The DHT returns our public
// address, and most home routers do not hairpin NAT, so dialing it from
// inside fails for reasons unrelated to the design. The port identifies
// the guider either way.
import { existsSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type DHT from "bittorrent-dht";
import type { PeerAddress } from "bittorrent-dht";
import Database from "better-sqlite3";
import { openCatalogue } from "../src/catalogue/db.js";
import { buildIndex, search } from "../src/catalogue/index.js";
import { loadSeedFile } from "../src/catalogue/seed.js";
import {
  announceGuider,
  findGuiders,
  GUIDER_KEY,
} from "../src/dht/discovery.js";
import { startNode } from "../src/dht/node.js";
import { queryGuider } from "../src/query/client.js";
import { createQueryServer, type QueryServer } from "../src/query/server.js";

const ROUNDS = Number(process.argv[2] ?? 20);
const ROUND_S = Number(process.argv[3] ?? 60);
const MEAN_LIFETIME_MIN = Number(process.argv[4] ?? 10);
const DB_FILE = process.argv[5] ?? "data/catalogue.db";
const SLOTS = Number(process.argv[6] ?? 3);
const MEAN_REJOIN_MIN = 2;
const REANNOUNCE_S = 5 * 60;
const UDP_BASE = 50400;
const QUERY = "linux";
// High enough that a lookup finishes instead of stopping early.
const MAX_ENDPOINTS = 1000;
const QUERY_TIMEOUT_MS = 2_000;
const OUT = fileURLToPath(
  new URL(
    `../simulation/${process.argv[7] ?? "churn-live-results.md"}`,
    import.meta.url,
  ),
);

interface Guider {
  id: number;
  dht: DHT;
  server: QueryServer;
  timer: NodeJS.Timeout;
  joinedRound: number;
}

const destroy = (dht: DHT) =>
  new Promise<void>((resolve) => dht.destroy(() => resolve()));
const leaveProb = 1 - Math.exp(-ROUND_S / 60 / MEAN_LIFETIME_MIN);
const joinProb = 1 - Math.exp(-ROUND_S / 60 / MEAN_REJOIN_MIN);

// Catalogue the guiders serve (all the same: this test is about
// discovery under churn; scripts/coverage.ts measures catalogue overlap).
const db = existsSync(DB_FILE)
  ? new Database(DB_FILE, { readonly: true })
  : (() => {
      const mem = openCatalogue(":memory:");
      loadSeedFile(
        mem,
        fileURLToPath(new URL("../test/fixtures/seed.jsonl", import.meta.url)),
      );
      buildIndex(mem);
      return mem;
    })();
const index = { search: (q: string, n: number) => search(db, q, n) };

const tmp = await mkdtemp(join(tmpdir(), "churn-live-"));
let nextId = 0;
let nextUdp = UDP_BASE + 1;
const online = new Map<number, Guider>();
/** query port -> guider id, for every guider that ever existed. */
const byPort = new Map<number, number>();
const departed = new Set<number>();
/** Guiders that left through churn, not the shutdown at the end. */
let leftDuringRun = 0;

async function startGuider(round: number): Promise<void> {
  const id = nextId++;
  const dht = await startNode({
    port: nextUdp++,
    stateFile: join(tmp, `g${id}.json`),
  });
  const server = await createQueryServer(index, 0);
  const announce = () =>
    announceGuider(dht, server.port).catch((err: Error) =>
      console.log(`  guider ${id}: announce failed: ${err.message}`),
    );
  await announce();
  const timer = setInterval(announce, REANNOUNCE_S * 1000);
  online.set(id, { id, dht, server, timer, joinedRound: round });
  byPort.set(server.port, id);
  console.log(`  guider ${id} joined (query port ${server.port})`);
}

async function stopGuider(g: Guider): Promise<void> {
  clearInterval(g.timer);
  online.delete(g.id);
  departed.add(g.id);
  await Promise.all([g.server.close(), destroy(g.dht)]);
  console.log(`  guider ${g.id} left`);
}

interface Round {
  round: number;
  online: number;
  /** Time until the lookup finished. */
  discoveryMs: number;
  /** Time until the first online guider came back. */
  firstOnlineMs: number | null;
  found: number;
  foundOnline: number;
  foundDeparted: number;
  foundOther: number;
  recall: number | null;
  answered: boolean;
  deadTriedFirst: number;
  queryMs: number | null;
}
const rounds: Round[] = [];

console.log(
  `Real-network churn test: ${ROUNDS} rounds x ${ROUND_S}s, ${SLOTS} slots, mean lifetime ${MEAN_LIFETIME_MIN} min`,
);
const client = await startNode({
  port: UDP_BASE,
  stateFile: join(tmp, "client.json"),
});
const existing = await findGuiders(client, {
  timeoutMs: 20_000,
  maxPeers: MAX_ENDPOINTS,
});
console.log(`Endpoints under the guider key before start: ${existing.length}`);
try {
  await Promise.all(Array.from({ length: SLOTS }, () => startGuider(0)));

  for (let round = 1; round <= ROUNDS; round++) {
    const roundStart = Date.now();
    console.log(`Round ${round}`);
    // Churn.
    for (const g of [...online.values()]) {
      if (Math.random() < leaveProb) await stopGuider(g);
    }
    const joins: Promise<void>[] = [];
    for (let free = SLOTS - online.size; free > 0; free--) {
      if (Math.random() < joinProb) joins.push(startGuider(round));
    }
    await Promise.all(joins);

    // Discovery.
    const t0 = performance.now();
    let firstOnlineMs: number | null = null;
    const onPeer = (peer: PeerAddress, key: Buffer) => {
      const id = byPort.get(peer.port);
      if (firstOnlineMs !== null || id === undefined || !online.has(id)) return;
      if (key.equals(GUIDER_KEY)) {
        firstOnlineMs = Math.round(performance.now() - t0);
      }
    };
    client.on("peer", onPeer);
    const found = await findGuiders(client, {
      timeoutMs: 20_000,
      maxPeers: MAX_ENDPOINTS,
    });
    client.off("peer", onPeer);
    const discoveryMs = Math.round(performance.now() - t0);
    const ids = found.map((p) => byPort.get(p.port));
    const foundOnline = new Set(
      ids.filter((id) => id !== undefined && online.has(id)),
    ).size;
    const foundDeparted = new Set(
      ids.filter((id) => id !== undefined && departed.has(id)),
    ).size;
    const foundOther = ids.filter((id) => id === undefined).length;

    // Query this run's endpoints in the order returned until one answers.
    let answered = false;
    let deadTriedFirst = 0;
    let queryMs: number | null = null;
    const q0 = performance.now();
    const own = found.filter((p) => byPort.has(p.port));
    for (const peer of own) {
      try {
        await queryGuider("127.0.0.1", peer.port, QUERY, QUERY_TIMEOUT_MS);
        answered = true;
        queryMs = Math.round(performance.now() - q0);
        break;
      } catch {
        deadTriedFirst++;
      }
    }

    const r: Round = {
      round,
      online: online.size,
      discoveryMs,
      firstOnlineMs,
      found: found.length,
      foundOnline,
      foundDeparted,
      foundOther,
      recall: online.size ? foundOnline / online.size : null,
      answered,
      deadTriedFirst,
      queryMs,
    };
    rounds.push(r);
    console.log(`  ${JSON.stringify(r)}`);

    const wait = ROUND_S * 1000 - (Date.now() - roundStart);
    if (wait > 0) await new Promise((res) => setTimeout(res, wait));
  }
  leftDuringRun = departed.size;
} finally {
  await Promise.all([...online.values()].map(stopGuider));
  await destroy(client);
  db.close();
  await rm(tmp, { recursive: true, force: true });
}

// Summary.
const withOnline = rounds.filter((r) => r.online > 0);
const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};
const summary = {
  rounds: rounds.length,
  roundSeconds: ROUND_S,
  meanLifetimeMin: MEAN_LIFETIME_MIN,
  guidersStarted: nextId,
  guidersLeft: leftDuringRun,
  discoverySuccess: withOnline.filter((r) => r.foundOnline > 0).length,
  roundsWithOnlineGuider: withOnline.length,
  meanRecall: mean(withOnline.map((r) => r.recall ?? 0)),
  medianDiscoveryMs: median(rounds.map((r) => r.discoveryMs)),
  medianFirstOnlineMs: median(
    rounds.flatMap((r) => (r.firstOnlineMs === null ? [] : [r.firstOnlineMs])),
  ),
  endpointsBeforeStart: existing.length,
  maxOtherEndpoints: Math.max(...rounds.map((r) => r.foundOther)),
  roundsWithStaleEndpoints: rounds.filter((r) => r.foundDeparted > 0).length,
  meanStaleEndpoints: mean(rounds.map((r) => r.foundDeparted)),
  queryAnswered: rounds.filter((r) => r.answered).length,
  meanDeadTriedFirst: mean(rounds.map((r) => r.deadTriedFirst)),
};
console.log("--- SUMMARY JSON ---");
console.log(JSON.stringify(summary, null, 2));

const pct = (a: number, b: number) =>
  b ? `${((a / b) * 100).toFixed(1)}% (${a}/${b})` : "n/a";
writeFileSync(
  OUT,
  `# Churn test on the real Mainline DHT

Run ${new Date().toISOString()}: ${summary.rounds} rounds of ${ROUND_S} s, ${SLOTS} guider slots, mean guider lifetime ${MEAN_LIFETIME_MIN} min, replacement after a mean ${MEAN_REJOIN_MIN} min. Repeat with \`npx tsx scripts/churn-live.ts ${ROUNDS} ${ROUND_S} ${MEAN_LIFETIME_MIN} ${DB_FILE} ${SLOTS}\`.

| Measure | Result |
|---|---|
| Guiders started / left during the run | ${summary.guidersStarted} / ${summary.guidersLeft} |
| Discovery success (found at least one online guider) | ${pct(summary.discoverySuccess, summary.roundsWithOnlineGuider)} |
| Mean recall (online guiders found / online) | ${(summary.meanRecall * 100).toFixed(1)}% |
| Median time to first online guider | ${summary.medianFirstOnlineMs} ms |
| Median time to finish the lookup | ${summary.medianDiscoveryMs} ms |
| Rounds where the DHT returned guiders that had left | ${pct(summary.roundsWithStaleEndpoints, summary.rounds)} |
| Mean stale endpoints per lookup | ${summary.meanStaleEndpoints.toFixed(2)} |
| Query answered by one of this run's guiders | ${pct(summary.queryAnswered, summary.rounds)} |
| Mean departed guiders tried before an answer | ${summary.meanDeadTriedFirst.toFixed(2)} |
| Other endpoints: before start / most in any round | ${summary.endpointsBeforeStart} / ${summary.maxOtherEndpoints} |

Per round:

| Round | Online | Found (online / left / other) | Recall | First online ms | Lookup ms | Answered | Dead tried |
|---|---|---|---|---|---|---|---|
${rounds
  .map(
    (r) =>
      `| ${r.round} | ${r.online} | ${r.found} (${r.foundOnline} / ${r.foundDeparted} / ${r.foundOther}) | ${r.recall === null ? "n/a" : `${(r.recall * 100).toFixed(0)}%`} | ${r.firstOnlineMs ?? "n/a"} | ${r.discoveryMs} | ${r.answered ? "yes" : "no"} | ${r.deadTriedFirst} |`,
  )
  .join("\n")}

Notes:
- All guiders and the client run on one machine and one public IP, each as its own DHT node with its own node ID and ports.
- "Other" endpoints are announces under the guider key that this run did not make (earlier runs, or other guiders). They are counted but not queried.
- The client dials \`127.0.0.1\` with each discovered port, so queries never leave this machine. Reaching a guider from another network is untested, and a departed guider refuses at once here where a remote one could cost a connect timeout.
- A guider that leaves does not unannounce (BEP 5 has no way to); the DHT keeps returning it until the storing nodes expire it, which is what the stale-endpoint rows measure.
`,
);
console.log(`wrote ${OUT}`);
process.exit(0);
