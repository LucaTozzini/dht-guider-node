# Churn test on the real Mainline DHT

Run 2026-12-15T04:54:48.064Z: 36 rounds of 50 s, 5 guider slots, mean guider lifetime 3 min, replacement after a mean 2 min. Repeat with `npx tsx scripts/churn-live.ts 36 50 3 data/catalogue.db 5`.

| Measure                                              | Result         |
| ---------------------------------------------------- | -------------- |
| Guiders started / left during the run                | 30 / 28        |
| Discovery success (found at least one online guider) | 100.0% (36/36) |
| Mean recall (online guiders found / online)          | 100.0%         |
| Median time to first online guider                   | 79 ms          |
| Median time to finish the lookup                     | 2604 ms        |
| Rounds where the DHT returned guiders that had left  | 97.2% (35/36)  |
| Mean stale endpoints per lookup                      | 14.25          |
| Query answered by one of this run's guiders          | 100.0% (36/36) |
| Mean departed guiders tried before an answer         | 3.72           |
| Other endpoints: before start / most in any round    | 0 / 3          |

Per round:

| Round | Online | Found (online / left / other) | Recall | First online ms | Lookup ms | Answered | Dead tried |
| ----- | ------ | ----------------------------- | ------ | --------------- | --------- | -------- | ---------- |
| 1     | 5      | 5 (5 / 0 / 0)                 | 100%   | 72              | 2498      | yes      | 0          |
| 2     | 4      | 6 (4 / 2 / 0)                 | 100%   | 73              | 2585      | yes      | 0          |
| 3     | 4      | 6 (4 / 2 / 0)                 | 100%   | 79              | 2420      | yes      | 0          |
| 4     | 2      | 6 (2 / 4 / 0)                 | 100%   | 74              | 2532      | yes      | 2          |
| 5     | 2      | 6 (2 / 4 / 0)                 | 100%   | 84              | 2727      | yes      | 2          |
| 6     | 2      | 8 (2 / 6 / 0)                 | 100%   | 83              | 2341      | yes      | 1          |
| 7     | 2      | 8 (2 / 6 / 0)                 | 100%   | 86              | 2496      | yes      | 1          |
| 8     | 3      | 9 (3 / 6 / 0)                 | 100%   | 80              | 2786      | yes      | 1          |
| 9     | 4      | 11 (4 / 7 / 0)                | 100%   | 70              | 2513      | yes      | 1          |
| 10    | 4      | 12 (4 / 8 / 0)                | 100%   | 70              | 2812      | yes      | 1          |
| 11    | 3      | 14 (3 / 10 / 0)               | 100%   | 83              | 2662      | yes      | 1          |
| 12    | 3      | 15 (3 / 11 / 0)               | 100%   | 73              | 2330      | yes      | 3          |
| 13    | 2      | 16 (2 / 13 / 0)               | 100%   | 81              | 2501      | yes      | 13         |
| 14    | 4      | 18 (4 / 13 / 0)               | 100%   | 74              | 2724      | yes      | 13         |
| 15    | 4      | 18 (4 / 13 / 0)               | 100%   | 77              | 2837      | yes      | 13         |
| 16    | 4      | 19 (4 / 14 / 0)               | 100%   | 80              | 2584      | yes      | 2          |
| 17    | 5      | 21 (5 / 14 / 1)               | 100%   | 79              | 2604      | yes      | 2          |
| 18    | 5      | 21 (5 / 14 / 1)               | 100%   | 80              | 2769      | yes      | 2          |
| 19    | 4      | 21 (4 / 15 / 1)               | 100%   | 73              | 2451      | yes      | 2          |
| 20    | 4      | 21 (4 / 15 / 1)               | 100%   | 81              | 2637      | yes      | 2          |
| 21    | 5      | 23 (5 / 16 / 1)               | 100%   | 74              | 2787      | yes      | 2          |
| 22    | 5      | 23 (5 / 16 / 1)               | 100%   | 79              | 2374      | yes      | 2          |
| 23    | 4      | 23 (4 / 17 / 1)               | 100%   | 75              | 2531      | yes      | 14         |
| 24    | 4      | 23 (4 / 17 / 1)               | 100%   | 81              | 2653      | yes      | 14         |
| 25    | 4      | 24 (4 / 18 / 1)               | 100%   | 70              | 2795      | yes      | 3          |
| 26    | 4      | 26 (4 / 20 / 1)               | 100%   | 69              | 2579      | yes      | 3          |
| 27    | 4      | 26 (4 / 20 / 1)               | 100%   | 79              | 2620      | yes      | 3          |
| 28    | 4      | 26 (4 / 20 / 1)               | 100%   | 75              | 2339      | yes      | 3          |
| 29    | 4      | 28 (4 / 22 / 1)               | 100%   | 81              | 2553      | yes      | 4          |
| 30    | 4      | 29 (4 / 22 / 2)               | 100%   | 81              | 2743      | yes      | 5          |
| 31    | 3      | 29 (3 / 23 / 2)               | 100%   | 80              | 2899      | yes      | 5          |
| 32    | 4      | 30 (4 / 23 / 2)               | 100%   | 76              | 2649      | yes      | 2          |
| 33    | 4      | 31 (4 / 23 / 3)               | 100%   | 77              | 2845      | yes      | 2          |
| 34    | 5      | 33 (5 / 24 / 3)               | 100%   | 69              | 2565      | yes      | 6          |
| 35    | 3      | 34 (3 / 27 / 3)               | 100%   | 79              | 2809      | yes      | 2          |
| 36    | 2      | 34 (2 / 28 / 3)               | 100%   | 80              | 2408      | yes      | 2          |

Notes:

- All guiders and the client run on one machine and one public IP, each as its own DHT node with its own node ID and ports.
- "Other" endpoints are announces under the guider key that this run did not make (earlier runs, or other guiders). They are counted but not queried.
- The client dials `127.0.0.1` with each discovered port, so queries never leave this machine. Reaching a guider from another network is untested, and a departed guider refuses at once here where a remote one could cost a connect timeout.
- A guider that leaves does not unannounce (BEP 5 has no way to); the DHT keeps returning it until the storing nodes expire it, which is what the stale-endpoint rows measure.
- Nothing else of ours was running, and no endpoints existed under the guider key before the start. Up to 3 endpoints this run did not announce appeared from round 17 on. Their owner is unknown.
- The client repeats the same lookup every round, so it already knows the nodes near the guider key. See the new-client check below for the cold case.

Reading: every online guider was found in every round, and this run's own guiders answered every query. The cost is stale endpoints. All 28 guiders that left were still being returned in the last round, so no announcement expired within the 30 minutes. The client tried 3.72 departed guiders on average before an answer, and 14 at worst. If each cost a full connect timeout over the internet, that would be about 7 s on average at this test's 2 s timeout, or 19 s at the client's default of 5 s. A client should query endpoints in parallel or remember which ones failed.

## New clients

`npx tsx scripts/cold-discovery.ts 10`, run just after the churn test: ten brand-new DHT nodes with no saved state, one guider lookup each.

| Measure                             | Result       |
| ----------------------------------- | ------------ |
| Clients that found endpoints        | 10 / 10      |
| Median time to join the DHT         | 3,044 ms     |
| Median (max) time to first endpoint | 156 (330) ms |
| Median time to finish the lookup    | 3,034 ms     |

No guiders from the churn test were running any more, so these endpoints were mostly or all departed guiders. This measures how fast the DHT returns endpoints, not how fast a query gets answered.
