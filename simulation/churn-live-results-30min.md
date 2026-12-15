# Churn test on the real Mainline DHT

Run 2026-12-15T03:02:15.112Z: 36 rounds of 50 s, 5 guider slots, mean guider lifetime 3 min, replacement after a mean 2 min. Repeat with `npx tsx scripts/churn-live.ts 36 50 3 data/catalogue.db 5`.

| Measure                                                | Result         |
| ------------------------------------------------------ | -------------- |
| Guiders started / left                                 | 39 / 39        |
| Discovery success (found at least one online guider)   | 100.0% (36/36) |
| Mean recall (online guiders found / online)            | 100.0%         |
| Median discovery latency                               | 2601 ms        |
| Rounds where the DHT returned guiders that had left    | 100.0% (36/36) |
| Mean stale endpoints per lookup                        | 18.06          |
| Query answered (first live endpoint in returned order) | 100.0% (36/36) |
| Mean dead endpoints tried before an answer             | 9.81           |

Per round:

| Round | Online | Found (online / left / other) | Recall | Discovery ms | Answered | Dead tried |
| ----- | ------ | ----------------------------- | ------ | ------------ | -------- | ---------- |
| 1     | 3      | 19 (3 / 3 / 13)               | 100%   | 2965         | yes      | 9          |
| 2     | 3      | 22 (3 / 5 / 14)               | 100%   | 3043         | yes      | 10         |
| 3     | 3      | 22 (3 / 5 / 14)               | 100%   | 2601         | yes      | 10         |
| 4     | 3      | 22 (3 / 6 / 13)               | 100%   | 3118         | yes      | 10         |
| 5     | 3      | 23 (3 / 7 / 13)               | 100%   | 3050         | yes      | 10         |
| 6     | 4      | 25 (4 / 7 / 13)               | 100%   | 2550         | yes      | 10         |
| 7     | 5      | 26 (5 / 7 / 13)               | 100%   | 2660         | yes      | 10         |
| 8     | 4      | 26 (4 / 8 / 13)               | 100%   | 2651         | yes      | 11         |
| 9     | 4      | 27 (4 / 9 / 13)               | 100%   | 2632         | yes      | 11         |
| 10    | 3      | 27 (3 / 10 / 13)              | 100%   | 2681         | yes      | 11         |
| 11    | 3      | 28 (3 / 10 / 14)              | 100%   | 2666         | yes      | 8          |
| 12    | 4      | 30 (4 / 11 / 14)              | 100%   | 2548         | yes      | 8          |
| 13    | 5      | 33 (5 / 13 / 14)              | 100%   | 2434         | yes      | 8          |
| 14    | 5      | 34 (5 / 14 / 14)              | 100%   | 2417         | yes      | 9          |
| 15    | 4      | 34 (4 / 15 / 14)              | 100%   | 2417         | yes      | 9          |
| 16    | 4      | 35 (4 / 16 / 14)              | 100%   | 2583         | yes      | 9          |
| 17    | 4      | 37 (4 / 18 / 14)              | 100%   | 2583         | yes      | 9          |
| 18    | 4      | 38 (4 / 19 / 14)              | 100%   | 2651         | yes      | 3          |
| 19    | 3      | 38 (3 / 20 / 14)              | 100%   | 2633         | yes      | 14         |
| 20    | 4      | 39 (4 / 20 / 14)              | 100%   | 2701         | yes      | 9          |
| 21    | 3      | 40 (3 / 21 / 15)              | 100%   | 2699         | yes      | 9          |
| 22    | 3      | 42 (3 / 22 / 16)              | 100%   | 2291         | yes      | 9          |
| 23    | 5      | 44 (5 / 22 / 16)              | 100%   | 2664         | yes      | 10         |
| 24    | 5      | 44 (5 / 22 / 16)              | 100%   | 2569         | yes      | 10         |
| 25    | 3      | 44 (3 / 24 / 16)              | 100%   | 2480         | yes      | 9          |
| 26    | 4      | 45 (4 / 24 / 16)              | 100%   | 2405         | yes      | 9          |
| 27    | 4      | 45 (4 / 24 / 16)              | 100%   | 2634         | yes      | 10         |
| 28    | 3      | 47 (3 / 27 / 16)              | 100%   | 2417         | yes      | 18         |
| 29    | 5      | 49 (5 / 27 / 16)              | 100%   | 2407         | yes      | 7          |
| 30    | 5      | 49 (5 / 27 / 16)              | 100%   | 2280         | yes      | 2          |
| 31    | 3      | 49 (3 / 29 / 16)              | 100%   | 2688         | yes      | 15         |
| 32    | 3      | 49 (3 / 29 / 16)              | 100%   | 2627         | yes      | 15         |
| 33    | 3      | 50 (3 / 30 / 16)              | 100%   | 339          | yes      | 15         |
| 34    | 3      | 50 (3 / 32 / 14)              | 100%   | 323          | yes      | 13         |
| 35    | 5      | 50 (5 / 33 / 11)              | 100%   | 244          | yes      | 4          |
| 36    | 5      | 50 (5 / 34 / 10)              | 100%   | 239          | yes      | 10         |

Notes:

- All guiders and the client run on one machine and one public IP, each as its own DHT node with its own node ID and ports.
- "Other" endpoints are announces under the guider key that this run did not make (earlier runs, or other guiders).
- A guider that leaves does not unannounce (BEP 5 has no way to); the DHT keeps returning it until the storing nodes expire it, which is what the stale-endpoint rows measure.
- Every guider here runs on this machine, so a query to a guider that has left is refused at once and the dead endpoints cost almost nothing (median 3 ms to an answer). Over the internet, each dead endpoint would cost a connect timeout (2 s in this client). Ten dead endpoints before an answer would then mean about 20 s.

Reading: discovery itself held up under heavy churn, with every online guider found in every round (median 2.6 s). The cost is stale endpoints. A guider that leaves cannot unannounce, so the DHT kept returning it, and the count grew steadily: 7 by round 6, 19 by round 18, 34 by round 36, with 39 guiders started in total. A client should query endpoints in parallel, or remember which ones failed, rather than trying them in returned order.
