# Churn simulation results

Seed: 42 (repeat with `npx tsx simulation/churn.ts 42`)
Catalogue: data/catalogue.db (1168 torrents, 8354 index rows); entries per keyword: "1080p"=231, "mkv"=146, "linux"=1

| Mean guider lifetime | Discovery success | Stale fraction of returned entries | Distinct guiders seen   |
| -------------------- | ----------------- | ---------------------------------- | ----------------------- |
| 10 min               | 100.0% (60/60)    | 0.0% (over 60 queries)             | 18 (of 29 that existed) |
| 30 min               | 100.0% (60/60)    | 8.3% (over 60 queries)             | 14 (of 15 that existed) |
| 60 min               | 100.0% (60/60)    | 36.7% (over 60 queries)            | 9 (of 10 that existed)  |

Model and assumptions:

- 5 guiders at t=0, all holding the same catalogue; 60 one-minute steps; one run per scenario.
- Guider session lifetime ~ Exponential(mean = scenario value). A replacement joins after Exponential(mean 5 min).
- Each minute the client discovers a guider (success if at least one is online), picks one online guider at random, and queries "1080p", "mkv", "linux" in turn.
- **Staleness assumption:** nothing rechecks entries, so an entry counts as stale if the guider holding it joined more than 30 minutes ago. Because all entries on a guider share its join time, each query is either 0% or 100% stale; the column is the mean over queries that returned entries. Failed discoveries are excluded from the stale average.
- Staleness here is a proxy based on guider age, not a measurement of whether torrents are actually dead.
