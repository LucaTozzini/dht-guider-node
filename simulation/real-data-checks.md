# Checks against the real catalogue

Catalogue: `data/catalogue.db`, 1,168 torrents crawled on 2026-12-04. Checks run 2026-12-14.

## Freshness: stale-entry rate after 10-11 days

`npx tsx scripts/recheck-all.ts data/catalogue.db 16` does one get_peers lookup per entry (10 s timeout, stopping at the first peer), then a second lookup for every entry that found none. Read-only: nothing is removed.

| Measure                             | Result        |
| ----------------------------------- | ------------- |
| Entries                             | 1,168         |
| Peers found, first pass             | 1,087         |
| Peers found only on the second pass | 11            |
| Still alive (peers on the DHT)      | 1,098 (94.0%) |
| No peers after two lookups          | 70            |
| **Stale-entry rate**                | **6.0%**      |
| Run time                            | 5.9 min       |

All entries were about 10.7 days old (one 67-minute crawl), so the run has no age breakdown. 11 of the 81 first-pass misses had peers on the second lookup. That is why the crawler's rechecker only removes an entry that has gone peerless and unseen for 48 hours, not after one failed lookup. Torrents with peers only on trackers count as stale here.

## Tokenizer: non-ASCII names

The check ran on a copy of the catalogue, with the index rebuilt by the current tokenizer.

- 278 of 1,168 names (23.8%) contain non-ASCII text. Under the original ASCII-only tokenizer, 45 of them (3.9% of the catalogue) had no searchable token at all; the rest could be found only by their ASCII parts. By script: Han 142, Cyrillic 111, kana 41, accented Latin 8, Hangul 7, Thai 2. A name can count toward more than one script.
- A sample query per script found its name. Examples: "аффинаж" (Cyrillic), "出席" (Han), "にろ" (kana), "그남" (Hangul), "หยุนซี" (Thai), "isshūkan" (accented Latin).
- Each name was also queried with all of its own non-ASCII tokens. The first version of the tokenizer found 251 of 274. The check exposed two bugs, both now fixed and covered by tests:
  1. The katakana long-vowel mark ー has Unicode script Common, so it split katakana words ("ジョガー", "トレーナー").
  2. Latin or digits glued to CJK ("HBF中最火", "犬buerquan") were swallowed into the CJK run, so "hbf" and "buerquan" found nothing.
- The rebuilt index holds 11,297 rows over 6,099 distinct tokens, up from 8,354 over 3,624.
- After the fix (`TOKENIZER_VERSION` 3): **274 of 274** are found, and "hbf", "buerquan", "ジョガー", "トレーナー" and "мажор минор" each return their name.

## Test suite

48 of 48 tests pass and none are skipped. That includes the live 3-node DHT discovery test, which runs because UDP is available on this machine. Full output is in [test-run.txt](test-run.txt).
