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
  search(query: string): SearchResult[];
}

/** One hit as sent over the wire (`matched` is internal to ranking). */
export interface QueryHit {
  infoHash: string;
  name: string;
  totalSize: number;
}

export interface QueryServer {
  /** The port the server is actually listening on. */
  port: number;
  /** Stop accepting connections and close open ones. */
  close(): Promise<void>;
}

/**
 * Serve keyword queries over TCP, one JSON object per line:
 * `{"q": "ubuntu desktop"}`. Each query gets one JSON line back: an
 * array of `{infoHash, name, totalSize}` in the index's ranked order.
 * A malformed line gets `{"error": "..."}` and the connection stays open.
 */
export function createQueryServer(
  index: QueryIndex,
  port: number,
): Promise<QueryServer> {
  return new Promise((resolve, reject) => {
    const sockets = new Set<Socket>();
    const server: Server = createServer((socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      // A misbehaving client must not take the server down.
      socket.on("error", () => {
        socket.destroy();
      });

      let buffer = "";
      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        let newline = buffer.indexOf("\n");
        while (newline !== -1) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (line) handleLine(socket, index, line);
          newline = buffer.indexOf("\n");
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
        close: () =>
          new Promise<void>((resolveClose) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => resolveClose());
          }),
      });
    });
  });
}

function handleLine(socket: Socket, index: QueryIndex, line: string): void {
  let request: unknown;
  try {
    request = JSON.parse(line);
  } catch {
    send(socket, { error: `malformed JSON: ${line}` });
    return;
  }
  if (
    typeof request !== "object" ||
    request === null ||
    typeof (request as { q?: unknown }).q !== "string"
  ) {
    send(socket, { error: 'query must be a JSON object with a "q" string' });
    return;
  }

  const results: QueryHit[] = index
    .search((request as { q: string }).q)
    .map(({ infoHash, name, totalSize }) => ({ infoHash, name, totalSize }));
  send(socket, results);
}

function send(socket: Socket, value: unknown): void {
  socket.write(`${JSON.stringify(value)}\n`);
}
