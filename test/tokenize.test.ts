import { describe, expect, it } from "vitest";
import { tokenize } from "../src/catalogue/index.js";

describe("tokenize", () => {
  it("lowercases tokens", () => {
    expect(tokenize("Ubuntu Desktop")).toEqual(["ubuntu", "desktop"]);
  });

  it("splits on punctuation", () => {
    expect(tokenize("Pop!_OS 22.04 LTS")).toEqual([
      "pop",
      "os",
      "22",
      "04",
      "lts",
    ]);
  });

  it("keeps numbers as tokens", () => {
    expect(tokenize("Ubuntu 24.04")).toEqual(["ubuntu", "24", "04"]);
  });

  it("splits on hyphens and slashes", () => {
    expect(tokenize("Xubuntu-Desktop/Guide")).toEqual([
      "xubuntu",
      "desktop",
      "guide",
    ]);
  });

  it("returns [] for an empty string", () => {
    expect(tokenize("")).toEqual([]);
  });

  it("returns [] for punctuation only", () => {
    expect(tokenize("... --- !!!")).toEqual([]);
  });

  it("dedupes repeated words", () => {
    expect(tokenize("the the cat the")).toEqual(["the", "cat"]);
  });
});
