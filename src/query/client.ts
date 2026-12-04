import { connect } from "node:net";
import type { QueryHit } from "./server.js";

/**
 * Ask a guider for `keywords` and return its ranked matches. Opens one
 * TCP connection, sends `{"q": keywords}` as a single JSON line, reads
 * one response line, and closes the connection.
 *
 * Rejects with a clear error when the connection is refused, the guider
 * reports an error, the response is not a JSON array, or no response
 * arrives within `timeoutMs` (default 5s).
 */
export async function queryGuider(
  host: string,
  port: number,
  keywords: string,
  timeoutMs = 5_000,
): Promise<QueryHit[]> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = "";
    const socket = connect(port, host);

    const fail = (err: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      reject(err);
    };
    const succeed = (hits: QueryHit[]): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.end();
      resolve(hits);
    };

    const timer = setTimeout(() => {
      fail(
        new Error(
          `query to guider ${host}:${port} timed out after ${timeoutMs} ms`,
        ),
      );
    }, timeoutMs);

    socket.on("connect", () => {
      socket.write(`${JSON.stringify({ q: keywords })}\n`);
    });
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const newline = buffer.indexOf("\n");
      if (newline === -1) return;
      const line = buffer.slice(0, newline).trim();
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        fail(
          new Error(`guider ${host}:${port} returned malformed JSON: ${line}`),
        );
        return;
      }
      if (typeof parsed === "object" && parsed !== null && "error" in parsed) {
        fail(
          new Error(
            `guider ${host}:${port} returned an error: ${String(
              (parsed as { error: unknown }).error,
            )}`,
          ),
        );
        return;
      }
      if (!Array.isArray(parsed)) {
        fail(
          new Error(
            `guider ${host}:${port} returned an unexpected response: ${line}`,
          ),
        );
        return;
      }
      succeed(parsed as QueryHit[]);
    });
    socket.on("error", (err) => {
      fail(
        new Error(
          `could not connect to guider ${host}:${port}: ${err.message}`,
        ),
      );
    });
    socket.on("close", () => {
      fail(
        new Error(
          `connection to guider ${host}:${port} closed before a response arrived`,
        ),
      );
    });
  });
}
