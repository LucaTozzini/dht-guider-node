import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { openCatalogue } from "../src/catalogue/db.js";
import { buildIndex, search } from "../src/catalogue/index.js";
import { loadSeedFile } from "../src/catalogue/seed.js";
import { createStore } from "../src/catalogue/store.js";

const SEED_PATH = fileURLToPath(
  new URL("./fixtures/seed.jsonl", import.meta.url),
);

/** Seed the in-memory catalogue and build the index; returns the db. */
function seededDb() {
  const db = openCatalogue(":memory:");
  expect(loadSeedFile(db, SEED_PATH)).toBe(100);
  expect(createStore(db).count()).toBe(100);
  buildIndex(db);
  return db;
}

// Expected orders below were verified by hand against seed.jsonl: results
// are ranked by matched desc, then name asc. With AND semantics every
// result matches all query tokens, so the order is name order.

describe("keyword index over the seed", () => {
  it("single-token query returns every matching entry, name order", () => {
    const db = seededDb();
    const results = search(db, "ubuntu");
    expect(results.map((r) => r.name)).toEqual([
      "Ubuntu 22.04.4 LTS Desktop",
      "Ubuntu 24.04 LTS Desktop amd64 ISO",
      "Ubuntu 24.10 Desktop Daily Build",
      "Ubuntu Budgie 24.04 Desktop Edition",
      "Ubuntu Desktop User Guide 2024",
      "Ubuntu MATE 24.04 Desktop",
      "Ubuntu Server 24.04 LTS",
      "Ubuntu Studio 24.04",
    ]);
    expect(results.every((r) => r.matched === 1)).toBe(true);
    // Token match, not substring: Xubuntu is not an ubuntu match.
    expect(results.map((r) => r.name)).not.toContain("Xubuntu 24.04 Desktop");
  });

  it("multi-token query ANDs the tokens, best matches first", () => {
    const db = seededDb();
    const results = search(db, "ubuntu desktop");
    expect(results.map((r) => r.name)).toEqual([
      "Ubuntu 22.04.4 LTS Desktop",
      "Ubuntu 24.04 LTS Desktop amd64 ISO",
      "Ubuntu 24.10 Desktop Daily Build",
      "Ubuntu Budgie 24.04 Desktop Edition",
      "Ubuntu Desktop User Guide 2024",
      "Ubuntu MATE 24.04 Desktop",
    ]);
    expect(results.every((r) => r.matched === 2)).toBe(true);
    // Entries with only one of the tokens are excluded.
    expect(results.map((r) => r.name)).not.toContain("Ubuntu Server 24.04 LTS");
    expect(results.map((r) => r.name)).not.toContain(
      "Docker Desktop 4.32 for Mac",
    );
  });

  it("carries totalSize through to the results", () => {
    const db = seededDb();
    const [first] = search(db, "ubuntu desktop");
    expect(first?.name).toBe("Ubuntu 22.04.4 LTS Desktop");
    const iso = search(db, "ubuntu desktop").find(
      (r) => r.name === "Ubuntu 24.04 LTS Desktop amd64 ISO",
    );
    expect(iso?.totalSize).toBe(6120328397);
  });

  it("returns [] for an unknown keyword and for an empty query", () => {
    const db = seededDb();
    expect(search(db, "nonexistentkeyword")).toEqual([]);
    expect(search(db, "")).toEqual([]);
    expect(search(db, "!!!")).toEqual([]);
  });

  it("reindexing is idempotent", () => {
    const db = seededDb();
    const countRows = () =>
      (
        db.prepare("SELECT COUNT(*) AS n FROM keyword_index").get() as {
          n: number;
        }
      ).n;
    const before = search(db, "ubuntu desktop");
    const rowsBefore = countRows();
    buildIndex(db);
    expect(countRows()).toBe(rowsBefore);
    expect(search(db, "ubuntu desktop")).toEqual(before);
    // Loading the seed twice inserts nothing the second time.
    expect(loadSeedFile(db, SEED_PATH)).toBe(0);
  });
});
