import { createHash } from "node:crypto";
import bencode, { type BencodeValue } from "bencode";

export class MetadataError extends Error {
  constructor(readonly reason: "hash_mismatch" | "malformed" | "no_name") {
    super(reason);
  }
}

export interface TorrentFile {
  path: string;
  size: number;
}

export interface ParsedInfo {
  name: string;
  files: TorrentFile[];
  totalSize: number;
}

const utf8 = new TextDecoder("utf-8"); // replaces invalid bytes with U+FFFD

/**
 * Verify a raw bencoded info dictionary against the info hash we asked
 * for, and extract the torrent's name, file list and total size. The info
 * hash is by definition the SHA-1 of these exact bytes, so a match proves
 * the metadata is genuine.
 *
 * Single-file torrents carry one `length` alongside the name; multi-file
 * torrents list their files under `files`, each with a `path` (array of
 * components) and a `length`.
 */
export function parseInfo(raw: Uint8Array, infoHash: string): ParsedInfo {
  const digest = createHash("sha1").update(raw).digest("hex");
  if (digest !== infoHash.toLowerCase()) {
    throw new MetadataError("hash_mismatch");
  }

  let info: BencodeValue;
  try {
    info = bencode.decode(raw);
  } catch {
    throw new MetadataError("malformed");
  }
  if (!isDict(info)) throw new MetadataError("malformed");

  // Prefer the explicit UTF-8 name some clients add for older encodings.
  const name = info["name.utf-8"] ?? info.name;
  if (!(name instanceof Uint8Array) || name.length === 0) {
    throw new MetadataError("no_name");
  }
  const decodedName = utf8.decode(name).trim() || "(unnamed)";

  const filesValue = info.files;
  if (filesValue !== undefined) {
    if (!Array.isArray(filesValue)) throw new MetadataError("malformed");
    const files = filesValue.map((entry) => {
      if (!isDict(entry)) throw new MetadataError("malformed");
      const components = entry["path.utf-8"] ?? entry.path;
      if (!Array.isArray(components)) throw new MetadataError("malformed");
      const parts = components.map((part) => {
        if (!(part instanceof Uint8Array)) {
          throw new MetadataError("malformed");
        }
        return utf8.decode(part);
      });
      const length = entry.length;
      if (typeof length !== "number") throw new MetadataError("malformed");
      return { path: parts.join("/"), size: length };
    });
    return {
      name: decodedName,
      files,
      totalSize: files.reduce((sum, f) => sum + f.size, 0),
    };
  }

  const length = info.length;
  if (typeof length !== "number") throw new MetadataError("malformed");
  return {
    name: decodedName,
    files: [{ path: decodedName, size: length }],
    totalSize: length,
  };
}

/**
 * Verify a raw bencoded info dictionary and extract just the torrent's
 * name. Kept for callers that only need the name.
 */
export function parseInfoDict(raw: Uint8Array, infoHash: string): string {
  return parseInfo(raw, infoHash).name;
}

function isDict(v: BencodeValue): v is { [key: string]: BencodeValue } {
  return (
    typeof v === "object" && !Array.isArray(v) && !(v instanceof Uint8Array)
  );
}
