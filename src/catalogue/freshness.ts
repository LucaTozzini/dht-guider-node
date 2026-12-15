import type { CatalogueStore } from "./store.js";

// Freshness: an entry is "seen" whenever the DHT shows the torrent still
// has peers: an announce_peer for it, a BEP 51 sample containing it, or
// a recheck lookup that finds peers. Entries nobody has seen for a long
// time are rechecked, and removed if the recheck finds no peers either.

export interface SeenWriter {
  /** Note that `infoHash` was seen just now. Written on the next flush. */
  mark(infoHash: string): void;
  /** Write pending marks now. */
  flush(): void;
  /** Flush and stop the timer. */
  stop(): void;
  readonly counts: { marked: number; written: number };
}

/**
 * Batch sightings of catalogued hashes into one last_seen UPDATE
 * transaction every `flushMs`. Popular torrents are sighted many times a
 * minute, so writing each sighting would be needless disk churn.
 */
export function createSeenWriter(
  store: Pick<CatalogueStore, "touch">,
  flushMs = 10_000,
  now: () => number = Date.now,
): SeenWriter {
  let pending = new Set<string>();
  const counts = { marked: 0, written: 0 };
  const flush = () => {
    if (pending.size === 0) return;
    const batch = pending;
    pending = new Set();
    counts.written += store.touch(batch, now());
  };
  const timer = setInterval(flush, flushMs);
  timer.unref();
  return {
    counts,
    mark(infoHash) {
      counts.marked++;
      pending.add(infoHash);
    },
    flush,
    stop() {
      clearInterval(timer);
      flush();
    },
  };
}

export interface RecheckOptions {
  /** Recheck entries not seen for this long (default 6h). */
  recheckAfterMs?: number;
  /**
   * Remove an entry when a recheck finds no peers and it hasn't been
   * seen for this long (default 48h). Must be >= recheckAfterMs; the gap
   * gives an entry several rechecks before it is dropped, so one unlucky
   * lookup doesn't remove a live torrent.
   */
  deadAfterMs?: number;
  /** Time between recheck rounds (default 60s). */
  intervalMs?: number;
  /** Entries looked up per round, in parallel (default 5). */
  batchSize?: number;
  /** Return true to skip a round, e.g. while the fetch queue is busy. */
  shouldPause?: () => boolean;
  now?: () => number;
}

export interface RecheckCounts {
  /** Lookups made. */
  checked: number;
  /** Lookups that found peers: last_seen refreshed. */
  alive: number;
  /** Lookups that found no peers. */
  noPeers: number;
  /** Entries removed as dead. */
  removed: number;
}

export interface Rechecker {
  readonly counts: RecheckCounts;
  /** Run one round now (what the timer does). */
  runOnce(): Promise<void>;
  stop(): void;
}

/**
 * Periodically re-look-up the least recently seen catalogue entries.
 * `countPeers` does a get_peers lookup and resolves with how many peers
 * it found. Found peers refresh last_seen; no peers for an entry unseen
 * for `deadAfterMs` removes it (through `store`, so an indexed store
 * also drops it from the keyword index).
 */
export function startRechecker(
  store: Pick<CatalogueStore, "staleSince" | "touch" | "remove">,
  countPeers: (infoHash: string) => Promise<number>,
  {
    recheckAfterMs = 6 * 60 * 60 * 1000,
    deadAfterMs = 48 * 60 * 60 * 1000,
    intervalMs = 60_000,
    batchSize = 5,
    shouldPause,
    now = Date.now,
  }: RecheckOptions = {},
): Rechecker {
  if (deadAfterMs < recheckAfterMs) {
    throw new Error("deadAfterMs must be >= recheckAfterMs");
  }
  const counts: RecheckCounts = {
    checked: 0,
    alive: 0,
    noPeers: 0,
    removed: 0,
  };
  // Entries that found no peers but aren't dead yet keep their old
  // last_seen, so they stay first in line; this holds them back until
  // their next recheck is due.
  const notBefore = new Map<string, number>();
  let running = false;
  let stopped = false;

  const checkOne = async (infoHash: string, lastSeen: number) => {
    let peers = 0;
    try {
      peers = await countPeers(infoHash);
    } catch {
      peers = 0;
    }
    if (stopped) return;
    const t = now();
    counts.checked++;
    if (peers > 0) {
      counts.alive++;
      notBefore.delete(infoHash);
      store.touch([infoHash], t);
      return;
    }
    counts.noPeers++;
    if (t - lastSeen >= deadAfterMs) {
      notBefore.delete(infoHash);
      if (store.remove(infoHash)) counts.removed++;
    } else {
      notBefore.set(infoHash, t + recheckAfterMs);
    }
  };

  const runOnce = async () => {
    if (running || stopped || shouldPause?.()) return;
    running = true;
    try {
      const t = now();
      for (const [hash, at] of notBefore) if (at <= t) notBefore.delete(hash);
      const due = store
        .staleSince(t - recheckAfterMs, batchSize + notBefore.size)
        .filter((e) => !notBefore.has(e.infoHash))
        .slice(0, batchSize);
      await Promise.all(due.map((e) => checkOne(e.infoHash, e.lastSeen)));
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => void runOnce(), intervalMs);
  timer.unref();
  return {
    counts,
    runOnce,
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
