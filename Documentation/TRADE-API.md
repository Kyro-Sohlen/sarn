# Trade API notes (PoE 1)

Everything here was measured against the live API on 2026-12-07 with an
unauthenticated client. Rates change; treat the numbers as "what we saw", not law.

## Endpoints

| Purpose | Call |
| --- | --- |
| Leagues | `GET /api/trade/data/leagues` |
| Stat list | `GET /api/trade/data/stats` |
| Search | `POST /api/trade/search/{leagueId}` |
| Fetch | `GET /api/trade/fetch/{ids}?query={searchId}` |
| Human page | `https://www.pathofexile.com/trade/search/{leagueId}/{searchId}` |

League ids are not display names: the current softcore league is id `Covens`
(text `Covens`). `Standard`, `Hardcore`, `Ruthless` and combos follow the same list.

## Measured sizes and limits

- Stat list: **2,152,851 bytes**, **18,680** entries in 14 groups
  (`explicit` 7,912, `enchant` 2,523, `crucible` 2,311, `implicit` 2,040, …).
  Cached to `%APPDATA%\Sarn\cache\trade-stats-poe1.json`, refreshed weekly.
- Search rate limit: `x-rate-limit-ip: 5:10:60,15:60:300,30:300:1800,600:21600:3600`
  → 5 per 10s, 15 per 60s, 30 per 300s (30-minute lockout if broken), 600 per 6h.
- Fetch rate limit: `x-rate-limit-ip: 12:4:10,16:12:300,50:300:300,1000:21600:1800`
  → **12 per 4 seconds**. Batch ids in one call (practical maximum 10).
- A 429 carries `Retry-After`. Observed: **1800** after a burst of development
  probing. Rate limits are per IP, shared with the user's own browser.

## Constraints that shaped the design

1. **Weighted-stat search is not available unauthenticated.**
   `{"type":"weight"}` with an object weight returns
   `Invalid stat weight type`; with a numeric weight it returns
   `Query is too complex. Please reduce the amount of filters used.`
   So the app uses an AND query, not the trade site's weighted sum.
2. **Unauthenticated queries are complexity-capped.** Six stat filters plus type
   and rarity are accepted; more ambitious combinations are not.
3. **A perfect rare often matches nothing.** Six good mods at a 10% margin can
   return `total: 0` while the same item without one mod returns results. Hence
   the bounded ladder in `client.js`: 10% margin → 30% margin → 30% margin with
   the last mod dropped. Every step is visible in the UI as a filter chip.
4. **Corruption must not be filtered.** Filtering `corrupted: true` cut a base
   market from 132 listings to 4. Listings show a corrupted badge instead.

## Query we send (rare item)

```json
{
  "query": {
    "status": { "option": "online" },
    "type": "Two-Toned Boots",
    "stats": [
      { "type": "and", "filters": [
        { "id": "explicit.stat_3299347043", "disabled": false, "value": { "min": 84 } }
      ]}
    ],
    "filters": { "type_filters": { "filters": { "rarity": { "option": "rare" } } } }
  },
  "sort": { "price": "asc" }
}
```

Uniques are searched by `name` (e.g. `"name": "Tabula Rasa"`) with no stat
filters — their mods are fixed, rolls are compared in the UI instead.

## Client behaviour

- One search (sometimes two or three, ladder) + one fetch per price check.
- Requests serialised, minimum gaps: search 2.5 s, fetch 1 s, data 250 ms.
- If GGG's own counters say the bucket is full, the next request waits for the
  reported period instead of walking into a 429.
- No retries on 429 inside a check; the UI reports the wait.
- `User-Agent: Sarn/0.1.0 (PoE1 trade overlay; contact: local)`.

## Not supported yet

Gems, currency, divination cards, maps (the parser recognises them, the pipeline
refuses them with `unsupported-kind`), and any authenticated feature.
