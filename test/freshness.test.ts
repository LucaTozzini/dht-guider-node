import { describe, expect, it } from "vitest";
import { openCatalogue } from "../src/catalogue/db.js";
import { startRechecker } from "../src/catalogue/freshness.js";
import { createIndexedStore, search } from "../src/catalogue/index.js";

const HOUR = 60 * 60 * 1000;
const NOW = 1000 * HOUR;
const hash = (c: string) => c.repeat(40);

describe("indexed store", () => {
  it("makes new entries searchable at once and drops removed ones", () => {
    const db = openCatalogue(":memory:");
    const store = createIndexedStore(db);
    store.add({ infoHash: hash("a"), name: "Война и мир", addedAt: 1 });
    store.add({ infoHash: hash("b"), name: "進撃の巨人 第1話", addedAt: 1 });

    expect(search(db, "мир").map((r) => r.infoHash)).toEqual([hash("a")]);
    expect(search(db, "巨人").map((r) => r.infoHash)).toEqual([hash("b")]);

    store.remove(hash("a"));
    expect(search(db, "мир")).toEqual([]);
  });
});

describe("freshness rechecks", () => {
  it("refreshes live entries, removes long-dead ones, keeps recently seen ones", async () => {
    const db = openCatalogue(":memory:");
    const store = createIndexedStore(db);
    // alive: unseen 10h, still has peers.
    store.add({ infoHash: hash("a"), name: "alive", addedAt: NOW - 10 * HOUR });
    // dead: unseen 50h, no peers.
    store.add({ infoHash: hash("b"), name: "dead", addedAt: NOW - 50 * HOUR });
    // quiet: unseen 10h, no peers, but not long enough to be dead.
    store.add({ infoHash: hash("c"), name: "quiet", addedAt: NOW - 10 * HOUR });
    // fresh: seen 1h ago, not due for a recheck.
    store.add({ infoHash: hash("d"), name: "fresh", addedAt: NOW - HOUR });

    const looked: string[] = [];
    const rechecker = startRechecker(
      store,
      async (h) => {
        looked.push(h);
        return h === hash("a") ? 3 : 0;
      },
      {
        recheckAfterMs: 6 * HOUR,
        deadAfterMs: 48 * HOUR,
        batchSize: 10,
        now: () => NOW,
      },
    );
    try {
      await rechecker.runOnce();

      expect(looked.sort()).toEqual([hash("a"), hash("b"), hash("c")]);
      expect(store.get(hash("a"))?.lastSeen).toBe(NOW);
      expect(store.has(hash("b"))).toBe(false);
      expect(search(db, "dead")).toEqual([]);
      expect(store.has(hash("c"))).toBe(true);
      expect(rechecker.counts).toEqual({
        checked: 3,
        alive: 1,
        noPeers: 2,
        removed: 1,
      });

      // The peerless-but-young entry isn't looked up again straight away.
      looked.length = 0;
      await rechecker.runOnce();
      expect(looked).toEqual([]);
    } finally {
      rechecker.stop();
    }
  });
});
