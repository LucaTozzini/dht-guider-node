import { describe, expect, it } from "vitest";
import { openCatalogue } from "../src/catalogue/db.js";
import { createStore } from "../src/catalogue/store.js";

describe("catalogue store new fields", () => {
  it("round-trips files, totalSize, firstSeen and lastSeen", () => {
    const store = createStore(openCatalogue(":memory:"));
    const item = {
      infoHash: "ab".repeat(20),
      name: "Album",
      addedAt: 1000,
      files: [
        { path: "disc1/track01.flac", size: 100 },
        { path: "cover.jpg", size: 50 },
      ],
      totalSize: 150,
      firstSeen: 900,
      lastSeen: 1100,
    };
    expect(store.add(item)).toBe(true);
    expect(store.get(item.infoHash)).toEqual(item);
  });

  it("defaults the new fields for an old-shape add", () => {
    const store = createStore(openCatalogue(":memory:"));
    const item = { infoHash: "cd".repeat(20), name: "Example", addedAt: 1 };
    expect(store.add(item)).toBe(true);
    expect(store.get(item.infoHash)).toEqual({
      ...item,
      files: [],
      totalSize: 0,
      firstSeen: 1,
      lastSeen: 1,
    });
  });

  it("returns undefined for an unknown info hash", () => {
    const store = createStore(openCatalogue(":memory:"));
    expect(store.get("ef".repeat(20))).toBeUndefined();
  });

  it("all() returns every stored row", () => {
    const store = createStore(openCatalogue(":memory:"));
    store.add({ infoHash: "ab".repeat(20), name: "B", addedAt: 1 });
    store.add({
      infoHash: "cd".repeat(20),
      name: "A",
      addedAt: 2,
      totalSize: 42,
    });
    expect(store.all().map((item) => item.name)).toEqual(["B", "A"]);
    expect(store.all()[1]?.totalSize).toBe(42);
  });
});
