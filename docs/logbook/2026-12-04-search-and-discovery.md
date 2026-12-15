---
title: Keyword search, guider discovery and churn simulation
date: 2026-12-04
---

# Keyword search, guider discovery and churn simulation

_2026-12-04_ · [← Logbook](./)

_Written up on 2026-12-14 from the commits, the crawl log and the simulation output. The query timings come from the final report, because they were not saved in the repo._

The crawler became a guider: its catalogue can be searched by keyword, other nodes can find it through the DHT, and it answers queries over TCP. The day also produced the main catalogue used in later tests and a first look at churn.

## What was built

- **Keyword index.** An inverted index with one row per (token, torrent) pair. A query returns torrents whose names contain every word, in name order. This replaced the plan in the [October entry](2026-10-24-crawler) to use SQLite's FTS5. Only names are indexed, not file paths.
- **File lists and sizes.** The catalogue now stores each torrent's files and total size as well as its name.
- **Guider discovery.** Guiders announce under one well-known key, the SHA-1 of `guider-v1`, with an ordinary `announce_peer`. Clients find them with an ordinary `get_peers`.
- **Query protocol.** One JSON object per line over TCP.

A bug in the demo is worth recording. Both demo guiders announced the same query port, and the DHT stores that as one endpoint, so discovery could never find two. Each guider now has its own port.

## The main crawl

One guider ran for 67 minutes from a home connection and was stopped by hand. A second, fresh crawl ran for 10 minutes.

| Measure                                    | 67-minute crawl | 10-minute crawl |
| ------------------------------------------ | --------------- | --------------- |
| Torrents catalogued                        | **1,168**       | 160             |
| Fetch success rate, at the last stats line | 16.9%           | 18.5%           |

At the last stats line the long crawl had 1,158 fetches and 5,705 failures. Failed TCP connections to peers were 53% of those failures, and "no peers found" was 26%. Growth was roughly linear, about 17 torrents a minute.

## Query speed

On the 1,168-torrent catalogue the index had 8,354 rows over 3,624 distinct tokens and built in about 150 ms.

| Query  | Results | Time        |
| ------ | ------- | ----------- |
| 1080p  | 231     | 6.3-15.3 ms |
| mkv    | 146     | 3.4-9.3 ms  |
| linux  | 1       | 0.1-0.4 ms  |
| ubuntu | 0       | -           |

The catalogue is mostly video, so "ubuntu" finds nothing.

## Churn simulation

Five simulated guiders held the same catalogue for 60 one-minute steps, leaving and being replaced at random (seed 42).

| Mean guider lifetime | Discovery success | Stale-entry proxy |
| -------------------- | ----------------- | ----------------- |
| 10 min               | 100% (60/60)      | 0%                |
| 30 min               | 100% (60/60)      | 8.3%              |
| 60 min               | 100% (60/60)      | 36.7%             |

Two limits on these numbers. The simulation does not model DHT lookups, so 100% only means some guider was always online. The stale-entry proxy counts every entry on a guider that joined more than 30 minutes ago, so it measures guider age, not dead torrents.

Full output: [simulation/results.md](https://github.com/LucaTozzini/dht-guider-node/blob/main/simulation/results.md).

## Next

- Measure staleness and churn on the real network instead of in simulation.
- Run the index, query server and guider announce inside the crawler, not only in the demo.
- Handle names that are not in ASCII.
