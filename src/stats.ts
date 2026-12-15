import type DHT from "bittorrent-dht";
import type { RecheckCounts } from "./catalogue/freshness.js";
import type { CatalogueStore } from "./catalogue/store.js";
import type { Harvester } from "./dht/harvester.js";
import type { Sampler } from "./dht/sampler.js";
import type { TrafficCounts } from "./dht/traffic.js";
import type { Logger } from "./log.js";
import type { FetchQueue } from "./metadata/queue.js";

export interface StatsSources {
  dht: DHT;
  store: Pick<CatalogueStore, "count">;
  queue: FetchQueue;
  sampler: Sampler;
  harvester: Harvester;
  traffic: TrafficCounts;
  rechecks: RecheckCounts;
  /** last_seen rows refreshed by passive sightings. */
  seen: { marked: number; written: number };
  guider?: {
    announces: { announced: number; failed: number };
    queries: { queries: number; errors: number };
  };
}

/**
 * Overhead per catalogue update: all network traffic the crawler caused,
 * divided by the changes it made to the catalogue. An update is a new
 * entry, a removed dead entry, or a last_seen refresh (from a recheck or
 * a passive sighting). Per new entry is reported too, since inserts are
 * what a guider's crawl is for.
 */
export function overhead(
  traffic: TrafficCounts,
  fetchBytes: number,
  updates: { inserted: number; removed: number; refreshed: number },
) {
  const queries = traffic.queriesOut;
  const bytes = traffic.bytesIn + traffic.bytesOut + fetchBytes;
  const total = updates.inserted + updates.removed + updates.refreshed;
  const per = (x: number, n: number) => (n > 0 ? Math.round(x / n) : null);
  return {
    updates: total,
    queriesPerUpdate: per(queries, total),
    bytesPerUpdate: per(bytes, total),
    queriesPerNewEntry: per(queries, updates.inserted),
    bytesPerNewEntry: per(bytes, updates.inserted),
  };
}

/** Everything the report's measurements need, as running totals. */
export function snapshot(sources: StatsSources, startedAt: number) {
  const { dht, store, queue, sampler, harvester, traffic, rechecks, seen } =
    sources;
  const c = queue.counts;
  return {
    event: "stats",
    uptimeS: Math.round((Date.now() - startedAt) / 1000),
    catalogue: store.count(),
    routingTable: dht.nodes.count(),
    queue: { waiting: queue.waiting(), running: queue.running(), ...c },
    sampler: { ...sampler.counts, frontier: sampler.frontierSize() },
    harvester: { ...harvester.counts },
    freshness: {
      ...rechecks,
      seenWritten: seen.written,
      // Share of rechecked entries that had no peers: the stale-entry rate.
      staleRate:
        rechecks.checked > 0
          ? Number((rechecks.noPeers / rechecks.checked).toFixed(3))
          : null,
    },
    traffic: { ...traffic },
    overhead: overhead(traffic, c.fetchBytesIn + c.fetchBytesOut, {
      inserted: c.fetched,
      removed: rechecks.removed,
      refreshed: rechecks.alive + seen.written,
    }),
    ...(sources.guider ? { guider: sources.guider } : {}),
  };
}

/** Log a stats line every `intervalMs`. */
export function startStats(
  log: Logger,
  sources: StatsSources,
  intervalMs: number,
) {
  const startedAt = Date.now();
  const logNow = () => log.info(snapshot(sources, startedAt));
  const timer = setInterval(logNow, intervalMs);
  timer.unref();
  return {
    /** Log one final line and stop. */
    stop() {
      clearInterval(timer);
      logNow();
    },
  };
}
