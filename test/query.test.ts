import { connect, createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { queryGuider } from "../src/query/client.js";
import {
  createQueryServer,
  type QueryIndex,
  type QueryServer,
  type SearchResult,
} from "../src/query/server.js";

/**
 * Small in-memory stub index implementing the `search(query)` interface
 * the real index module (src/catalogue/index.ts) will provide. AND
 * across tokens, ranked by matching-token count desc, then name asc.
 */
const ENTRIES: SearchResult[] = [
  {
    infoHash: "aa".repeat(20),
    name: "Ubuntu Desktop 24.04 LTS",
    totalSize: 4_500_000_000,
    matched: 0,
  },
  {
    infoHash: "bb".repeat(20),
    name: "Ubuntu Server Guide",
    totalSize: 1_200_000,
    matched: 0,
  },
  {
    infoHash: "cc".repeat(20),
    name: "Debian Desktop Handbook",
    totalSize: 900_000,
    matched: 0,
  },
];

const stubIndex: QueryIndex = {
  search(query: string): SearchResult[] {
    const tokens = query
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    return ENTRIES.map((entry) => ({
      ...entry,
      matched: tokens.filter((token) =>
        entry.name.toLowerCase().includes(token),
      ).length,
    }))
      .filter((entry) => entry.matched === tokens.length && tokens.length > 0)
      .sort((x, y) => y.matched - x.matched || x.name.localeCompare(y.name));
  },
};

let server: QueryServer | undefined;
afterEach(async () => {
  if (server) {
    await server.close();
    server = undefined;
  }
});

/** Read one line from a raw socket. */
function readLine(socket: ReturnType<typeof connect>): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const newline = buffer.indexOf("\n");
      if (newline !== -1) resolve(buffer.slice(0, newline));
    });
    socket.on("error", reject);
  });
}

describe("query protocol", () => {
  it("returns ranked matches for a query", async () => {
    server = await createQueryServer(stubIndex, 0);

    const hits = await queryGuider("127.0.0.1", server.port, "ubuntu desktop");
    expect(hits).toEqual([
      {
        infoHash: "aa".repeat(20),
        name: "Ubuntu Desktop 24.04 LTS",
        totalSize: 4_500_000_000,
      },
    ]);
  });

  it("returns ranked single-token matches in name order", async () => {
    server = await createQueryServer(stubIndex, 0);

    const hits = await queryGuider("127.0.0.1", server.port, "ubuntu");
    expect(hits).toEqual([
      {
        infoHash: "aa".repeat(20),
        name: "Ubuntu Desktop 24.04 LTS",
        totalSize: 4_500_000_000,
      },
      {
        infoHash: "bb".repeat(20),
        name: "Ubuntu Server Guide",
        totalSize: 1_200_000,
      },
    ]);
  });

  it("returns an empty array for an unknown keyword", async () => {
    server = await createQueryServer(stubIndex, 0);

    const hits = await queryGuider("127.0.0.1", server.port, "zorblax");
    expect(hits).toEqual([]);
  });

  it("answers a malformed line with an error and keeps the connection open", async () => {
    server = await createQueryServer(stubIndex, 0);

    const socket = connect(server.port, "127.0.0.1");
    try {
      socket.write("not json\n");
      const errorLine = await readLine(socket);
      expect(JSON.parse(errorLine)).toMatchObject({
        error: expect.any(String),
      });

      // Same connection still answers a good query afterwards.
      socket.write(`${JSON.stringify({ q: "debian desktop" })}\n`);
      const goodLine = await readLine(socket);
      expect(JSON.parse(goodLine)).toEqual([
        {
          infoHash: "cc".repeat(20),
          name: "Debian Desktop Handbook",
          totalSize: 900_000,
        },
      ]);
    } finally {
      socket.destroy();
    }
  });

  it("rejects on connection refused with a clear error", async () => {
    // Port 1 is (practically) never listening.
    await expect(queryGuider("127.0.0.1", 1, "ubuntu")).rejects.toThrow(
      /could not connect to guider 127\.0\.0\.1:1/,
    );
  });

  it("rejects when the guider never answers", async () => {
    // Black hole: accepts the connection, never responds.
    const blackHole: Server = createServer(() => {});
    await new Promise<void>((resolve) => blackHole.listen(0, resolve));
    const port = (blackHole.address() as { port: number }).port;
    try {
      await expect(
        queryGuider("127.0.0.1", port, "ubuntu", 500),
      ).rejects.toThrow(/timed out after 500 ms/);
    } finally {
      blackHole.close();
    }
  }, 10_000);

  it("returns at most maxResults hits", async () => {
    server = await createQueryServer(stubIndex, 0, { maxResults: 1 });

    const hits = await queryGuider("127.0.0.1", server.port, "ubuntu");
    expect(hits.map((h) => h.name)).toEqual(["Ubuntu Desktop 24.04 LTS"]);
  });

  it("disconnects a client whose line exceeds maxLineBytes", async () => {
    server = await createQueryServer(stubIndex, 0, { maxLineBytes: 64 });

    const socket = connect(server.port, "127.0.0.1");
    try {
      const closed = new Promise<void>((resolve) =>
        socket.on("close", () => resolve()),
      );
      socket.write("x".repeat(1000));
      expect(JSON.parse(await readLine(socket))).toMatchObject({
        error: expect.stringMatching(/longer than 64 bytes/),
      });
      await closed;
    } finally {
      socket.destroy();
    }
  });
});
