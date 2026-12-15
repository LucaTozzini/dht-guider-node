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

  it("keeps letters in any script", () => {
    expect(tokenize("Война и мир 1080p")).toEqual([
      "война",
      "и",
      "мир",
      "1080p",
    ]);
    expect(tokenize("Café ＵＢＵＮＴＵ")).toEqual(["café", "ubuntu"]);
  });

  it("splits CJK runs into character bigrams", () => {
    expect(tokenize("進撃の巨人 Season 2")).toEqual([
      "進撃",
      "撃の",
      "の巨",
      "巨人",
      "season",
      "2",
    ]);
  });

  // Both from real catalogue names.
  it("keeps the katakana long-vowel mark inside its word", () => {
    expect(tokenize("ジョガー")).toEqual(["ジョ", "ョガ", "ガー"]);
  });

  it("splits Latin and digits off CJK they are glued to", () => {
    expect(tokenize("HBF中最火1080P超清")).toEqual([
      "hbf",
      "中最",
      "最火",
      "1080p",
      "超清",
    ]);
  });
});
