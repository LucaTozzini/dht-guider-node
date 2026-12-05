/**
 * Churn simulation for the guider design.
 *
 * Questions:
 *   1. Can a client still find a guider when guiders keep leaving?
 *   2. How stale does the catalogue get when entries are never rechecked?
 *
 * Run: npx tsx simulation/churn.ts [seed]
 * Writes simulation/results.md alongside this file.
 */
import { writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const SLOTS = 5; // guiders online at the start
const MINUTES = 60; // simulated minutes, 1-minute steps
const MEAN_LIFETIMES = [10, 30, 60]; // scenarios (minutes)
const MEAN_REJOIN_DELAY = 5; // replacement joins after Exp(5) minutes
const STALE_AFTER = 30; // entries held by a guider older than this are stale
const KEYWORDS = ["1080p", "mkv", "linux"];
const DB_PATH = fileURLToPath(new URL("../data/catalogue.db", import.meta.url));
const OUT_PATH = fileURLToPath(new URL("./results.md", import.meta.url));

const seed = Number(process.argv[2] ?? 42);
if (!Number.isInteger(seed)) throw new Error(`seed must be an integer`);

/** mulberry32: small seeded PRNG so a run can be repeated exactly. */
function makeRng(s: number): () => number {
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const exp = (rng: () => number, mean: number) => -mean * Math.log(1 - rng());

/** Catalogue: keyword -> number of matching entries (identical on every guider). */
function loadCatalogue(): { source: string; hits: Map<string, number> } {
  const hits = new Map<string, number>();
  if (existsSync(DB_PATH)) {
    const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
    const torrents = (
      db.prepare("SELECT COUNT(*) AS n FROM catalogue").get() as { n: number }
    ).n;
    const rows = (
      db.prepare("SELECT COUNT(*) AS n FROM keyword_index").get() as {
        n: number;
      }
    ).n;
    const stmt = db.prepare(
      "SELECT COUNT(*) AS n FROM keyword_index WHERE token = ?",
    );
    for (const k of KEYWORDS) hits.set(k, (stmt.get(k) as { n: number }).n);
    db.close();
    return {
      source: `data/catalogue.db (${torrents} torrents, ${rows} index rows)`,
      hits,
    };
  }
  // Synthetic fallback matching the measured size: 1,168 torrents, 8,354 index
  // rows (~7.15 tokens/torrent). Each keyword appears in a fixed share of names.
  const share: Record<string, number> = {
    "1080p": 0.2,
    mkv: 0.15,
    linux: 0.02,
  };
  for (const k of KEYWORDS) hits.set(k, Math.round(1168 * (share[k] ?? 0)));
  return { source: "synthetic (1,168 torrents, 8,354 index rows)", hits };
}

interface Guider {
  id: number;
  joinedAt: number;
  leavesAt: number;
}

interface Result {
  meanLifetime: number;
  discovery: number;
  staleFraction: number;
  answered: number;
  distinctSeen: number;
  totalGuiders: number;
}

function runScenario(
  meanLifetime: number,
  hits: Map<string, number>,
  rng: () => number,
): Result {
  // Pre-generate each slot's guider sessions over the horizon.
  const guiders: Guider[] = [];
  for (let slot = 0; slot < SLOTS; slot++) {
    let joinedAt = 0;
    while (joinedAt < MINUTES) {
      const leavesAt = joinedAt + exp(rng, meanLifetime);
      guiders.push({ id: guiders.length, joinedAt, leavesAt });
      joinedAt = leavesAt + exp(rng, MEAN_REJOIN_DELAY);
    }
  }

  let found = 0;
  let staleSum = 0;
  let answered = 0;
  const seen = new Set<number>();
  for (let t = 0; t < MINUTES; t++) {
    const online = guiders.filter((g) => g.joinedAt <= t && t < g.leavesAt);
    if (online.length === 0) continue; // discovery failed, no query this minute
    found++;
    const g = online[Math.floor(rng() * online.length)]!;
    seen.add(g.id);
    const returned = hits.get(KEYWORDS[t % KEYWORDS.length]!) ?? 0;
    if (returned === 0) continue; // nothing returned, nothing to be stale
    const stale = t - g.joinedAt > STALE_AFTER ? returned : 0;
    staleSum += stale / returned;
    answered++;
  }
  return {
    meanLifetime,
    discovery: found / MINUTES,
    staleFraction: answered ? staleSum / answered : 0,
    answered,
    distinctSeen: seen.size,
    totalGuiders: guiders.length,
  };
}

const { source, hits } = loadCatalogue();
const rng = makeRng(seed);
const results = MEAN_LIFETIMES.map((m) => runScenario(m, hits, rng));

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const table = [
  "| Mean guider lifetime | Discovery success | Stale fraction of returned entries | Distinct guiders seen |",
  "|---|---|---|---|",
  ...results.map(
    (r) =>
      `| ${r.meanLifetime} min | ${pct(r.discovery)} (${Math.round(r.discovery * MINUTES)}/${MINUTES}) | ${pct(r.staleFraction)} (over ${r.answered} queries) | ${r.distinctSeen} (of ${r.totalGuiders} that existed) |`,
  ),
].join("\n");

const hitList = KEYWORDS.map((k) => `"${k}"=${hits.get(k)}`).join(", ");
const report = `# Churn simulation results

Seed: ${seed} (repeat with \`npx tsx simulation/churn.ts ${seed}\`)
Catalogue: ${source}; entries per keyword: ${hitList}

${table}

Model and assumptions:
- ${SLOTS} guiders at t=0, all holding the same catalogue; ${MINUTES} one-minute steps; one run per scenario.
- Guider session lifetime ~ Exponential(mean = scenario value). A replacement joins after Exponential(mean ${MEAN_REJOIN_DELAY} min).
- Each minute the client discovers a guider (success if at least one is online), picks one online guider at random, and queries ${KEYWORDS.map((k) => `"${k}"`).join(", ")} in turn.
- **Staleness assumption:** nothing rechecks entries, so an entry counts as stale if the guider holding it joined more than ${STALE_AFTER} minutes ago. Because all entries on a guider share its join time, each query is either 0% or 100% stale; the column is the mean over queries that returned entries. Failed discoveries are excluded from the stale average.
- Staleness here is a proxy based on guider age, not a measurement of whether torrents are actually dead.
`;

console.log(`seed=${seed}`);
console.log(report);
writeFileSync(OUT_PATH, report);
console.log(`wrote ${OUT_PATH}`);
