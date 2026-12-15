# Churn test on the real Mainline DHT

> **Superseded by [churn-live-results-clean.md](churn-live-results-clean.md).** Coverage crawlers were running during this test and answered some of its queries, so use the clean run for the report.

Run 2026-12-15T02:19:30.790Z: 12 rounds of 50 s, 3 guider slots, mean guider lifetime 3 min, replacement after a mean 2 min. Repeat with `npx tsx scripts/churn-live.ts 12 50 3`.

| Measure                                                | Result         |
| ------------------------------------------------------ | -------------- |
| Guiders started / left during the run                  | 7 / 4          |
| Discovery success (found at least one online guider)   | 100.0% (12/12) |
| Mean recall (online guiders found / online)            | 100.0%         |
| Median discovery latency                               | 2366 ms        |
| Rounds where the DHT returned guiders that had left    | 100.0% (12/12) |
| Mean stale endpoints per lookup                        | 2.75           |
| Query answered (first live endpoint in returned order) | 100.0% (12/12) |
| Mean dead endpoints tried before an answer             | 0.00           |

Per round:

| Round | Online | Found (online / left / other) | Recall | Discovery ms | Answered | Dead tried |
| ----- | ------ | ----------------------------- | ------ | ------------ | -------- | ---------- |
| 1     | 2      | 6 (2 / 1 / 3)                 | 100%   | 2466         | yes      | 0          |
| 2     | 2      | 6 (2 / 1 / 3)                 | 100%   | 2466         | yes      | 0          |
| 3     | 2      | 6 (2 / 1 / 3)                 | 100%   | 2401         | yes      | 0          |
| 4     | 2      | 7 (2 / 2 / 3)                 | 100%   | 2400         | yes      | 0          |
| 5     | 1      | 7 (1 / 3 / 3)                 | 100%   | 2366         | yes      | 0          |
| 6     | 1      | 7 (1 / 3 / 3)                 | 100%   | 2366         | yes      | 0          |
| 7     | 2      | 8 (2 / 3 / 3)                 | 100%   | 2350         | yes      | 0          |
| 8     | 2      | 8 (2 / 3 / 3)                 | 100%   | 2367         | yes      | 0          |
| 9     | 2      | 9 (2 / 4 / 3)                 | 100%   | 2284         | yes      | 0          |
| 10    | 3      | 10 (3 / 4 / 3)                | 100%   | 2302         | yes      | 0          |
| 11    | 3      | 10 (3 / 4 / 3)                | 100%   | 2253         | yes      | 0          |
| 12    | 3      | 10 (3 / 4 / 3)                | 100%   | 2351         | yes      | 0          |

Notes:

- All guiders and the client run on one machine and one public IP, each as its own DHT node with its own node ID and ports.
- "Other" endpoints are announces under the guider key that this run did not make (earlier runs, or other guiders).
- A guider that leaves does not unannounce (BEP 5 has no way to); the DHT keeps returning it until the storing nodes expire it, which is what the stale-endpoint rows measure.
- Coverage crawlers were running on the same machine and announcing under the same key, and the client queried whatever endpoints it found. Their query counters show they answered 11 of the 12 queries, so those answers did not come from this run's guiders. Discovery recall is unaffected, because it counts only this run's guiders.
- The client dialled `127.0.0.1` with each discovered port. Discovery went through the real DHT, but the queries never left the machine, so reaching a guider from another network is untested.
