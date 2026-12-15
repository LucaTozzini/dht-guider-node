// Multi-guider catalogue coverage: one guider vs. several.
//
// Usage: npx tsx scripts/coverage.ts <db> <db> [db...] [-- query...]
//
// Each db is the catalogue of one guider (e.g. crawlers run with
// different GN_DATA_DIR and GN_PORT). Coverage of a set of guiders is the
// share of the union of all catalogues that the set holds between them.
// For every k = 1..n it reports the mean, min and max coverage over all
// sets of k guiders, so "ask one guider" vs. "ask several" is a number.
// The same is done for query results: for each query, the share of all
// distinct hits that k guiders return together.
//
// Read-only: opens every db with readonly: true.
import Database from "better-sqlite3";
import { search } from "../src/catalogue/index.js";

const args = process.argv.slice(2);
const split = args.indexOf("--");
const files = split === -1 ? args : args.slice(0, split);
const queries = split === -1 ? [] : args.slice(split + 1);
if (files.length < 2) {
  console.error(
    "usage: npx tsx scripts/coverage.ts <db> <db> [db...] [-- query...]",
  );
  process.exit(2);
}

/** Every k-element subset of [0, n). n is small (a handful of guiders). */
function subsets(n: number, k: number): number[][] {
  const out: number[][] = [];
  const pick = (start: number, acc: number[]) => {
    if (acc.length === k) return void out.push([...acc]);
    for (let i = start; i < n; i++) pick(i + 1, [...acc, i]);
  };
  pick(0, []);
  return out;
}

/** Mean/min/max share of `all` covered by unions of k of the `sets`. */
function coverageByK(sets: Set<string>[], all: Set<string>) {
  const rows = [];
  for (let k = 1; k <= sets.length; k++) {
    const shares = subsets(sets.length, k).map((pick) => {
      const union = new Set<string>();
      for (const i of pick) for (const h of sets[i]!) union.add(h);
      return all.size ? union.size / all.size : 0;
    });
    rows.push({
      k,
      mean: shares.reduce((a, b) => a + b, 0) / shares.length,
      min: Math.min(...shares),
      max: Math.max(...shares),
    });
  }
  return rows;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

const dbs = files.map((f) => new Database(f, { readonly: true }));
try {
  const catalogues = dbs.map(
    (db) =>
      new Set(
        db.prepare("SELECT info_hash FROM catalogue").pluck().all() as string[],
      ),
  );
  const union = new Set(catalogues.flatMap((c) => [...c]));

  console.log(`Union of ${files.length} catalogues: ${union.size} torrents`);
  files.forEach((f, i) =>
    console.log(
      `  ${f}: ${catalogues[i]!.size} (${pct(catalogues[i]!.size / union.size)} of union)`,
    ),
  );

  console.log("\nPairwise overlap (Jaccard):");
  for (const [a, b] of subsets(files.length, 2) as [number, number][]) {
    const shared = [...catalogues[a]!].filter((h) =>
      catalogues[b]!.has(h),
    ).length;
    const either = catalogues[a]!.size + catalogues[b]!.size - shared;
    console.log(
      `  ${files[a]} / ${files[b]}: ${shared} shared, ${pct(either ? shared / either : 0)}`,
    );
  }

  const report = {
    union: union.size,
    catalogues: files.map((f, i) => ({ file: f, size: catalogues[i]!.size })),
    coverage: coverageByK(catalogues, union),
    queries: {} as Record<string, unknown>,
  };
  console.log("\n| Guiders asked | Mean coverage | Min | Max |");
  console.log("|---|---|---|---|");
  for (const r of report.coverage) {
    console.log(`| ${r.k} | ${pct(r.mean)} | ${pct(r.min)} | ${pct(r.max)} |`);
  }

  for (const q of queries) {
    const hits = dbs.map(
      (db) => new Set(search(db, q, 10_000).map((h) => h.infoHash)),
    );
    const all = new Set(hits.flatMap((h) => [...h]));
    const byK = coverageByK(hits, all);
    report.queries[q] = { distinctHits: all.size, coverage: byK };
    console.log(
      `\nQuery "${q}": ${all.size} distinct hits across guiders; ` +
        byK.map((r) => `k=${r.k}: ${pct(r.mean)}`).join(", "),
    );
  }

  console.log("--- SUMMARY JSON ---");
  console.log(JSON.stringify(report, null, 2));
} finally {
  for (const db of dbs) db.close();
}
