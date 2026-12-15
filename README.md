# Guider Nodes: Keyword Search for the BitTorrent DHT

CSC 466 (Overlay and Peer-to-Peer Networking) course project, University of Victoria.
Luca Tozzini, solo project.

## What this is

BitTorrent's Mainline DHT answers exactly one question: given an info hash, which peers have it. It cannot be searched. If you do not already know the hash, you need a website to tell you one, and those websites are centralized points of failure.

A guider node (GN) is a DHT participant that also crawls. It harvests info hashes from DHT traffic, fetches torrent metadata from peers with BEP 9, and builds a local catalogue that maps file names and metadata to info hashes. Other nodes can then ask a guider for a keyword and get matching hashes back, then download as usual through the normal DHT.

Guiders are discovered in-protocol: each one registers under a fixed, well-known DHT key, found with an ordinary get_peers lookup. No central index, no separate directory.

Project website (logbook, updates, results): https://lucatozzini.github.io/dht-guider-node/

## Milestones

| Dates                | Milestone                                                                                      | Status                                  |
| -------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------- |
| Oct 10-23, 2026      | Crawler: join the Mainline DHT, harvest info hashes, fetch metadata (BEP 9), start the logbook | Done                                    |
| Oct 24 - Nov 6, 2026 | Local index and keyword search, guider discovery, midterm progress demo                        | Done                                    |
| Nov 7-20, 2026       | Simulation under churn: catalogue coverage, query latency, one vs. several guiders             | Done                                    |
| Nov 21 - Dec 4, 2026 | Freshness rechecks, cross-checking between guiders, final integration, report and demo         | Done, except cross-checking (not built) |

## Running a guider

`npm run dev` starts the full node: it joins the Mainline DHT, crawls (BEP 51 sampling plus incoming announces), fetches metadata with BEP 9, and indexes each torrent the moment it is stored. It also serves keyword queries over TCP on `GN_QUERY_PORT` (default 6882) and announces itself under the guider key every 15 minutes. Settings are in [.env.example](.env.example).

- **Search** tokenizes names in any script. CJK names (no spaces between words) are indexed as character bigrams, so any two-character substring finds them.
- **Freshness.** Announces and BEP 51 samples of a catalogued torrent refresh its `last_seen`. Entries unseen for 6 hours get a get_peers recheck, and an entry with no peers that has been unseen for 48 hours is removed. Torrents tracked only by trackers, with no peers on the DHT, look dead to this check.
- **Query server limits.** A request line can be at most 4 KiB (a longer one closes the connection), and a query returns at most 100 hits.
- **Stats line** (every minute) reports the stale-entry rate (rechecks that found no peers), the DHT and BEP 9 traffic, and the overhead per catalogue update (queries and bytes per insert, removal or `last_seen` refresh, and per new entry).

Measurement scripts:

- `npx tsx scripts/coverage.ts <db> <db> [...] [-- query...]` compares the catalogues of several guiders. It reports how much of their union one, two or more guiders cover, overall and for each query.
- `npx tsx scripts/churn-live.ts [rounds] [roundSeconds] [meanLifetimeMin] [dbFile] [slots] [outFile]` runs a churn test on the real Mainline DHT. Guiders join and leave at random while a client keeps discovering and querying them. Results of the main run: [simulation/churn-live-results-clean.md](simulation/churn-live-results-clean.md).
- `npx tsx scripts/cold-discovery.ts [clients]` measures how long brand-new clients take to find guider endpoints.
- `npx tsx scripts/recheck-all.ts [dbFile]` looks up every entry of a catalogue once (read-only) and reports its stale-entry rate. Results: [simulation/real-data-checks.md](simulation/real-data-checks.md).
- `npx tsx simulation/churn.ts [seed]` is the offline churn simulation.

## Evaluation

Two cross-checked methods:

- Live measurement on the Mainline DHT: hash discovery rate, metadata fetch success rate, catalogue growth, stale-entry rate.
- Simulation under churn: catalogue coverage, query latency, and whether asking several guiders improves results over asking one.

## Logbook

Progress and measurement notes are kept in the logbook and posted to the project website as the work goes.

## References

- Maymounkov and Mazieres, Kademlia: A Peer-to-Peer Information System Based on the XOR Metric (2002).
- BEP 5 (DHT Protocol) and BEP 9 (Extension for Peers to Send Metadata Files).
- Falkner et al., An Analysis of BitTorrent's Two Kademlia-Based DHTs (2007).
