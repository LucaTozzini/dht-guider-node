---
title: Guider Nodes
---

# Guider Nodes: Keyword Search for the BitTorrent DHT

CSC 466 (Overlay and Peer-to-Peer Networking) course project, University of Victoria. Luca Tozzini, solo project.

BitTorrent's Mainline DHT answers exactly one question: given an info hash, which peers have it. It cannot be searched. A **guider node** is a DHT participant that also crawls: it collects info hashes, fetches their metadata from peers with BEP 9, and builds a local catalogue mapping torrent names to info hashes. Other nodes can then ask a guider for a keyword and download the matching torrents through the normal DHT. Guiders are discovered in-protocol, by registering under a well-known DHT key.

- [Logbook](logbook/): progress and measurement notes
- [Source code](https://github.com/LucaTozzini/dht-guider-node)

## Milestones

| Planned dates        | Milestone                                                                                      | Status                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Oct 10-23, 2026      | Crawler: join the Mainline DHT, harvest info hashes, fetch metadata (BEP 9), start the logbook | Done                                                                                                     |
| Oct 24 - Nov 6, 2026 | Local index and keyword search, guider discovery, midterm progress demo                        | Done (code finished Dec 4)                                                                               |
| Nov 7-20, 2026       | Simulation under churn: catalogue coverage, query latency, one vs. several guiders             | Done (Dec 4 and 14). Coverage and latency were measured on the real network instead of simulated         |
| Nov 21 - Dec 4, 2026 | Freshness rechecks, cross-checking between guiders, final integration, report and demo         | Done (Dec 14), except cross-checking, which was [not built](logbook/2026-12-14-live-evaluation#not-done) |
