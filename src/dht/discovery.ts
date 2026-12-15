import { createHash } from "node:crypto";
import type DHT from "bittorrent-dht";
import type { PeerAddress } from "bittorrent-dht";
import { findPeers, type FindPeersOptions } from "./node.js";

/**
 * The well-known key guiders announce under: SHA-1 of the constant
 * "guider-v1". Any client that knows the constant can find guiders with
 * an ordinary get_peers lookup on this key (BEP 5).
 */
export const GUIDER_KEY_STRING = "guider-v1";

/** The 20-byte well-known guider key. */
export const GUIDER_KEY: Buffer = guiderKey();

/** SHA-1 of the constant "guider-v1" (20-byte Buffer). */
export function guiderKey(): Buffer {
  return createHash("sha1").update(GUIDER_KEY_STRING).digest();
}

/**
 * Announce this node as a guider on the well-known key, advertising
 * `port` as the port its query server listens on. Resolves once the
 * announce_peer queries have completed.
 */
export function announceGuider(dht: DHT, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    dht.announce(guiderKey(), port, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

/** Find guiders with a get_peers lookup on the well-known key. */
export function findGuiders(
  dht: DHT,
  opts?: FindPeersOptions,
): Promise<PeerAddress[]> {
  return findPeers(dht, guiderKey(), opts);
}

export interface GuiderAnnouncer {
  readonly counts: { announced: number; failed: number };
  stop(): void;
}

/**
 * Announce as a guider now and every `intervalMs` after (default 15
 * min). Mainline nodes forget announced peers after about 30 minutes,
 * so a guider that stops re-announcing drops out of discovery on its
 * own: that is how a guider leaving is noticed. `onResult` gets each
 * attempt's outcome, e.g. for logging.
 */
export function startGuiderAnnouncer(
  dht: DHT,
  port: number,
  intervalMs = 15 * 60 * 1000,
  onResult?: (err: Error | null) => void,
): GuiderAnnouncer {
  const counts = { announced: 0, failed: 0 };
  let stopped = false;
  const announce = () => {
    announceGuider(dht, port).then(
      () => {
        if (stopped) return;
        counts.announced++;
        onResult?.(null);
      },
      (err: Error) => {
        if (stopped) return;
        counts.failed++;
        onResult?.(err);
      },
    );
  };
  announce();
  const timer = setInterval(announce, intervalMs);
  timer.unref();
  const stop = () => {
    stopped = true;
    clearInterval(timer);
  };
  dht.once("close", stop);
  return { counts, stop };
}
