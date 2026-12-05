import { createHash } from "node:crypto";
import bencode from "bencode";
import { describe, expect, it } from "vitest";
import { parseInfo } from "../src/metadata/parse.js";

function hashOf(info: unknown): { raw: Uint8Array; infoHash: string } {
  const raw = bencode.encode(info as never);
  return { raw, infoHash: createHash("sha1").update(raw).digest("hex") };
}

describe("parseInfo file lists", () => {
  it("returns a single file for a single-file torrent", () => {
    const { raw, infoHash } = hashOf({
      name: "Big Buck Bunny",
      "piece length": 16384,
      length: 1000,
      pieces: new Uint8Array(20),
    });
    expect(parseInfo(raw, infoHash)).toEqual({
      name: "Big Buck Bunny",
      files: [{ path: "Big Buck Bunny", size: 1000 }],
      totalSize: 1000,
    });
  });

  it("returns every file for a multi-file torrent", () => {
    const { raw, infoHash } = hashOf({
      name: "Album",
      "piece length": 16384,
      files: [
        { path: ["disc1", "track01.flac"], length: 100 },
        { path: ["disc1", "track02.flac"], length: 200 },
        { path: ["cover.jpg"], length: 50 },
      ],
      pieces: new Uint8Array(20),
    });
    expect(parseInfo(raw, infoHash)).toEqual({
      name: "Album",
      files: [
        { path: "disc1/track01.flac", size: 100 },
        { path: "disc1/track02.flac", size: 200 },
        { path: "cover.jpg", size: 50 },
      ],
      totalSize: 350,
    });
  });

  it("rejects metadata that doesn't match the info hash", () => {
    const { infoHash } = hashOf({ name: "Big Buck Bunny", length: 1000 });
    const tampered = bencode.encode({ name: "Something Else", length: 1000 });
    expect(() => parseInfo(tampered, infoHash)).toThrow("hash_mismatch");
  });

  it("rejects an info dict with neither length nor files", () => {
    const { raw, infoHash } = hashOf({ name: "No Length" });
    expect(() => parseInfo(raw, infoHash)).toThrow("malformed");
  });
});
