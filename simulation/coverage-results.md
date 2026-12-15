# Multi-guider coverage on the real Mainline DHT

Run 2026-12-14: two fresh guiders crawled for 12 minutes at the same time, from one machine, each with its own node ID (`GN_DATA_DIR=data/cov-a` / `data/cov-b`). Measured with `npx tsx scripts/coverage.ts data/cov-a/catalogue.db data/cov-b/catalogue.db -- mkv 1080p`.

| Guiders asked | Mean coverage of union | Min    | Max    |
| ------------- | ---------------------- | ------ | ------ |
| 1             | 50.0%                  | 47.1%  | 52.9%  |
| 2             | 100.0%                 | 100.0% | 100.0% |

- Union 433 torrents (204 + 229), **0 shared**.
- Queries: "mkv" 49 distinct hits, "1080p" 94; one guider returned 50% of them on average, two returned all.

Overhead per update from the same runs (final stats lines; an update is an insert, removal or last_seen refresh):

| Guider | New entries | Rechecks (alive / no peers) | DHT queries per update | Bytes per update (DHT + BEP 9) | Bytes per new entry |
| ------ | ----------- | --------------------------- | ---------------------- | ------------------------------ | ------------------- |
| a      | 197         | 30 / 0                      | 390                    | 183,600                        | 211,559             |
| b      | 222         | 20 / 0                      | 358                    | 186,129                        | 202,897             |

Caveats: one short run. The two crawlers start in different parts of the keyspace and BEP 51 samples are local to the nodes queried, so early catalogues barely overlap. Overlap should grow with crawl time; rerun with longer crawls before drawing conclusions. The rechecks used shortened timers (`GN_RECHECK_AFTER_MS=180000`) so they would fire within the run.
