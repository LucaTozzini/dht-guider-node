---
title: Freshness, Unicode search and live evaluation
date: 2026-12-14
---

# Freshness, Unicode search and live evaluation

_2026-12-14_ · [← Logbook](./)

The remaining pieces went into the crawler, and the open questions were measured on the real Mainline DHT. Everything ran on one machine behind one public IP.

## What was built

- **One process.** The crawler indexes torrents as it stores them, serves queries, and re-announces as a guider every 15 minutes.
- **Freshness.** Announces and BEP 51 samples of a known torrent refresh its last seen time. Entries unseen for 6 hours get a `get_peers` recheck. An entry with no peers that has been unseen for 48 hours is removed.
- **Unicode search.** Names in any script are indexed. Chinese, Japanese and Korean text is indexed as overlapping pairs of characters.
- **Query limits.** Request lines are capped at 4 KiB and replies at 100 results.
- **Overhead tracking.** The stats line reports DHT and BEP 9 traffic per catalogue update.

## Finding 1: the catalogue goes stale slowly

Every torrent in the December 4 catalogue was looked up again when it was about 10.7 days old. **70 of 1,168 (6.0%) had no peers.** Of the 81 that found no peers on the first lookup, 11 had peers on a second try, so one failed lookup is not proof that a torrent is dead.

## Finding 2: real names broke the tokenizer

278 of the 1,168 names (23.8%) contain non-ASCII text. Under the old tokenizer 45 of them had no searchable word at all.

The first Unicode version found only 251 of 274 names by their own non-ASCII words. Real data exposed two bugs: the Japanese long-vowel mark (ー) split words in half, and Latin text attached to Chinese or Japanese characters could not be searched. After fixing both, all 274 are found.

## Finding 3: guiders barely overlap

Three guiders crawled at the same time for 40 minutes.

| Minutes | Combined catalogue | Shared by any pair |
| ------- | ------------------ | ------------------ |
| 10      | 563                | 0                  |
| 20      | 1,049              | 1                  |
| 30      | 1,564              | 1                  |
| 40      | 2,042              | 1                  |

Asking more guiders therefore found almost entirely new torrents. This does not show how big the network is. Each guider's catalogue clusters around its own node ID, so part of the low overlap may come from how the crawler walks the DHT.

Crawling cost about 360-560 DHT queries and 180-270 KB per catalogue update, or roughly 6 GB a day at this rate.

## Finding 4: discovery survives churn, but dead guiders pile up

Guiders joined and left for 30 minutes (36 rounds, 5 slots, mean lifetime 3 minutes) while a client kept looking for them.

| Measure                                      | Result       |
| -------------------------------------------- | ------------ |
| Online guiders found                         | 100%         |
| Queries answered                             | 100% (36/36) |
| Median time to first online guider           | 79 ms        |
| Median time to finish the lookup             | 2.6 s        |
| Guiders started / left during the run        | 30 / 28      |
| Mean departed guiders tried before an answer | 3.72         |

BEP 5 has no way to withdraw an announce. All 28 guiders that left were still being returned at the end, so a client should query several endpoints at once and remember which ones failed.

Ten brand-new clients got their first endpoint in a median of 156 ms, after about 3 seconds to join the DHT.

The client connected to guiders over `127.0.0.1`, so reaching a guider from another network is still untested.

## Mistakes and corrections

- **The first churn runs were contaminated.** Coverage crawlers were running at the same time under the same guider key and answered some of the queries: 11 of 12 in the short run and 8 of 36 in the long one. The test now queries only its own guiders and was rerun with no other guiders of ours running. The table above is from the rerun.
- **Guiders that left were overcounted.** The script included guiders it shut down at the end. The first 30-minute run had 34 departures, not 39.
- **The catalogue age was first written as 10-13 days.** It was about 10.7.

The result files were corrected, and the two earlier churn runs are marked as superseded.

## Result files

- [Churn test (clean run)](https://github.com/LucaTozzini/dht-guider-node/blob/main/simulation/churn-live-results-clean.md)
- [Coverage and overhead](https://github.com/LucaTozzini/dht-guider-node/blob/main/simulation/coverage-results.md)
- [Staleness and tokenizer checks](https://github.com/LucaTozzini/dht-guider-node/blob/main/simulation/real-data-checks.md)

## Not done

- Cross-checking between guiders was planned but not built. Every guider reads a torrent's name from the same metadata, so agreement between them would not show that the name is honest.
- Queries between different networks, runs lasting days, and retrying failed fetches are untested.
