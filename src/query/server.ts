import { createServer, type Server, type Socket } from "node:net";

/** One ranked search hit, as the index returns it. */
export interface SearchResult {
  infoHash: string;
  name: string;
  totalSize: number;
  /** Number of query tokens this entry matched. */
  matched: number;
}

/** The index interface the query server needs: just a `search` method. */
export interface QueryIndex {
  /** Ranked matches for `query`, at most `limit` of them. */
  search(query: string, limit: number): SearchResult[];
}

export interface QueryServerOptions {
  /**
   * Longest request line accepted, in bytes (default 4 KiB). A client
   * that sends more without a newline gets an error and is disconnected,
   * so it can't make the server buffer without bound.
   */
  maxLineBytes?: number;
  /** Most hits returned per query (default 100). */
  maxResults?: number;
}

/** One hit as sent over the wire (`matched` is internal to ranking). */
export interface QueryHit {
  infoHash: string;
  name: string;
  totalSize: number;
}

export interface QueryServerCounts {
  queries: number;
  errors: number;
}

export interface QueryServer {
  /** The port the server is actually listening on. */
  port: number;
  /** Queries answered, and lines answered with an error. */
  readonly counts: QueryServerCounts;
  /** Stop accepting connections and close open ones. */
  close(): Promise<void>;
}

/**
 * Serve keyword queries over TCP, one JSON object per line:
 * `{"q": "ubuntu desktop"}`. Each query gets one JSON line back: an
 * array of `{infoHash, name, totalSize}` in the index's ranked order,
 * at most `maxResults` long. A malformed line gets `{"error": "..."}`
 * and the connection stays open; an over-long line closes it.
 */
export function createQueryServer(
  index: QueryIndex,
  port: number,
  { maxLineBytes = 4096, maxResults = 100 }: QueryServerOptions = {},
): Promise<QueryServer> {
  return new Promise((resolve, reject) => {
    const sockets = new Set<Socket>();
    const counts: QueryServerCounts = { queries: 0, errors: 0 };
    const server: Server = createServer((socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      // A misbehaving client must not take the server down.
      socket.on("error", () => {
        socket.destroy();
      });

      // Raw bytes, so the cap counts bytes and a multi-byte character
      // split across chunks is decoded whole.
      let buffer = Buffer.alloc(0);
      let closing = false;
      socket.on("data", (chunk: Buffer) => {
        if (closing) return;
        buffer = Buffer.concat([buffer, chunk]);
        let newline = buffer.indexOf(0x0a);
        while (newline !== -1 && newline <= maxLineBytes) {
          const line = buffer.subarray(0, newline).toString("utf8").trim();
          buffer = buffer.subarray(newline + 1);
          if (line) handleLine(socket, index, line, maxResults, counts);
          newline = buffer.indexOf(0x0a);
        }
        const pending = newline === -1 ? buffer.length : newline;
        if (pending > maxLineBytes) {
          closing = true;
          counts.errors++;
          buffer = Buffer.alloc(0);
          send(socket, {
            error: `request line longer than ${maxLineBytes} bytes`,
          });
          socket.end();
        }
      });
    });
    server.on("error", reject);
    server.listen(port, () => {
      const address = server.address();
      if (typeof address !== "object" || address === null) {
        server.close();
        reject(new Error("query server is not listening on a TCP port"));
        return;
      }
      resolve({
        port: address.port,
        counts,
        close: () =>
          new Promise<void>((resolveClose) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => resolveClose());
          }),
      });
    });
  });
}

function handleLine(
  socket: Socket,
  index: QueryIndex,
  line: string,
  maxResults: number,
  counts: QueryServerCounts,
): void {
  let request: unknown;
  try {
    request = JSON.parse(line);
  } catch {
    counts.errors++;
    send(socket, { error: `malformed JSON: ${line.slice(0, 200)}` });
    return;
  }
  if (
    typeof request !== "object" ||
    request === null ||
    typeof (request as { q?: unknown }).q !== "string"
  ) {
    counts.errors++;
    send(socket, { error: 'query must be a JSON object with a "q" string' });
    return;
  }

  const results: QueryHit[] = index
    .search((request as { q: string }).q, maxResults)
    .slice(0, maxResults)
    .map(({ infoHash, name, totalSize }) => ({ infoHash, name, totalSize }));
  counts.queries++;
  send(socket, results);
}

function send(socket: Socket, value: unknown): void {
  socket.write(`${JSON.stringify(value)}\n`);
}
