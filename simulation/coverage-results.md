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

## Longer run: three guiders, 40 minutes

Run 2026-12-14: three fresh guiders (`data/cov3-a`, `-b`, `-c`) crawled at the same time for 40 minutes with default settings, from one machine. Coverage was snapshotted every 10 minutes with `npx tsx scripts/coverage.ts data/cov3-a/catalogue.db data/cov3-b/catalogue.db data/cov3-c/catalogue.db -- mkv 1080p`.

| Minutes | Union | Shared (any pair) | 1 guider (mean, min-max) | 2 guiders (mean, min-max) | 3 guiders |
| ------- | ----- | ----------------- | ------------------------ | ------------------------- | --------- |
| 10      | 563   | 0                 | 33.3% (29.1-35.7%)       | 66.7% (64.3-70.9%)        | 100%      |
| 20      | 1,049 | 1                 | 33.4% (27.5-36.6%)       | 66.7% (63.4-72.6%)        | 100%      |
| 30      | 1,564 | 1                 | 33.4% (29.4-35.7%)       | 66.7% (64.3-70.7%)        | 100%      |
| 40      | 2,042 | 1                 | 33.3% (29.2-35.9%)       | 66.7% (64.2-70.9%)        | 100%      |

Queries at 40 minutes: "mkv" 266 distinct hits and "1080p" 451. One guider returns 33.3% of them, two return 66.7%, three return all.

Against the 10-day-old catalogue (`data/catalogue.db`, 1,168 torrents crawled Dec 4), the three new catalogues share 1 torrent in total.

Overhead per update, final stats lines after 40 minutes:

| Guider | New entries | DHT queries per update | Bytes per update (DHT + BEP 9) |
| ------ | ----------- | ---------------------- | ------------------------------ |
| a      | 732         | 455                    | 239,675                        |
| b      | 596         | 558                    | 271,843                        |
| c      | 713         | 457                    | 243,117                        |

Passive freshness worked live: guiders a and b each refreshed `last_seen` on catalogued torrents they saw again (2 and 1 rows). No rechecks were due, because with default settings nothing goes 6 hours unseen within a 40-minute run.

Reading: overlap did not grow between 10 and 40 minutes. It stayed at 0-1 shared torrents while each catalogue grew about 4x. Every guider is drawing a tiny sample from a far larger population, so at this crawl rate catalogue coverage scales linearly with the number of guiders asked. A client gains coverage from every guider it adds, which supports querying several guiders rather than one.
