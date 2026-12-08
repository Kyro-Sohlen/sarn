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
- Search, re-read 2026-12-07 19:0x with `x-rate-limit-rules: Ip`:

  ```
  x-rate-limit-ip: 5:10:60,15:60:300,30:300:1800,600:21600:3600
  x-rate-limit-ip-state: 1:10:0,1:60:0,13:300:0,63:21600:0
  ```

  Read as: 5 per 10 s (60 s penalty), 15 per 60 s (300 s), **30 per 300 s (1800 s)**,
  600 per 6 h. The short windows look generous; the 5-minute bucket is the one that
  actually limits sustained use — **6 searches per minute on average**.
- Fetch: `12:4:10,16:12:300,50:300:300,1000:21600:1800` → **12 per 4 seconds**.
  Batch ids in one call (practical maximum 10).
- A 429 carries `Retry-After`. Observed: **1800** after a burst during development.
  Limits are per IP, shared with the user's browser.

## Budget discipline: one search per check

The earlier design ran a relaxation ladder automatically (up to 3 searches per check),
which spent the 30-per-5-minutes bucket three times faster than necessary. Current rule:

- **One search + one fetch per check.** Full stop.
- When nothing matches at a 90% margin, the UI offers **"Search wider"** — that button is
  another single search at a 70% margin (and one more step that drops the last mod).
- Filter chips are user-initiated too: each toggle is one search.
- A check refuses to start when the next legal search is more than 5 s away.

At one request per check, the 5-minute bucket allows ~30 checks per 5 minutes — far more
than a person actually hovers items in that time.

## How Awakened PoE Trade actually avoids limits (verified in its source)

Checked on 2026-12-07 against `SnosMe/awakened-poe-trade`:

- **No `POESESSID` anywhere in the repo** (`gh api search/code` → 0 results). It does not
  use an account session, and users do not paste tokens.
- `RATE_LIMIT_RULES.SEARCH` and `.FETCH` are sets of `RateLimiter(max, window)` seeded
  conservatively at **1 request per 5 s**, then rebuilt from the response headers via
  `adjustRateLimits(...)`.
- Every call goes through `RateLimiter.waitMulti(...)`, which queues when a bucket is
  full rather than failing.
- Search and fetch responses are **cached for 300 s** (`Cache.ts`, `CACHE_TTL = 300`),
  keyed by the query body and the id set, so re-checking the same item costs nothing.

So the working recipe is: sliding windows from headers + a queue + a 5-minute cache +
one search per item. Sarn now does all four. The session support described below is an
extra for heavy users, not the standard path.

## Sessions and account-scoped limits (optional extra)

Anonymous requests get `x-rate-limit-rules: Ip` only — one bucket shared by everything
on that IP, including the user's browser. A `POESESSID` makes requests account-scoped;
GGG then reports `Ip,Account`, and the account bucket belongs to that user alone.

Sarn supports it as an **optional, encrypted** setting. It is not required: by default
the app runs on the IP bucket exactly like Awakened, with the cache and limiter doing the
work.

- Stored via Electron `safeStorage` (DPAPI on Windows) in
  `%APPDATA%\Sarn\trade-session.bin`, mode 0600. Never in `settings.json`, never logged.
- Decrypted into memory once at startup; only ever sent as `Cookie: POESESSID=…` to
  `www.pathofexile.com` (host is checked, not just the scheme).
- Removable in one click; the file is deleted and the in-memory copy dropped.
- Validation: 16–128 alphanumeric characters, or it refuses to store.

The limiter handles both scopes: it keeps a bucket per `(policy, scope)`, records each
request against both, and waits for the stricter one. When a session is set and GGG
returns `Ip,Account`, the IP bucket still applies — the account bucket is additional
headroom, not an exemption.

**Not yet verified with a real token:** the header shape for an authenticated request is
documented and reported by other tools, but this project has not seen one on the wire.
First user with a session will confirm it; the limiter is already written for it.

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
- Requests serialised; a politeness floor of 400 ms between identical calls.
- **Sliding-window limiter** (`src/main/trade/limiter.js`): seeds from the published
  rules, then adopts the exact numbers from `x-rate-limit-ip` on every response and
  tracks its own request history per policy. Before each call it computes the precise
  wait for every bucket (5/10s, 15/60s, 30/300s for search; 12/4s, 16/12s for fetch),
  so a burst of filter toggling cannot walk into the 15-per-minute wall.
- A `restricted` value in `x-rate-limit-ip-state`, or a 429, sets a hard block that is
  **persisted** to `%APPDATA%\Sarn\rate-limit.json` — a cooldown survives a restart.
- If the next legal slot is more than 90 s away, the call fails fast with
  `rate-limited` and the remaining seconds instead of parking a promise. Above 5 s the
  price check refuses to start at all.
- Unit tests: `npm run rate:test` (11 cases, simulated clock, no network).
- Transport: `net.request` inside Electron (Chromium's network service), Node `https`
  in scripts. Global `fetch` in the Electron main process proved unreliable here —
  see KNOWN_ISSUES.

## Status and rarity policy

- Status is always `available` — the trade site's **Instant Buyout and In Person**. `any`
  and the online-only modes are deliberately not offered; offline sellers trade through
  Faustus, and `any` only adds unbuyable noise.
- **No rarity filter for rare / magic / normal items.** Several kinds (mercenary
  warrants, for one) carry no trade rarity at all, so `rarity: normal` matched zero
  listings while the site's `Any` matched hundreds. Uniques keep `rarity: unique`,
  because the name already identifies them.

## One stat group, always

```json
"stats": [ { "type": "and", "filters": [ … ] } ]
```

Never `AND` / `OR` / `NOT` groups — those are what tips a query over GGG's complexity
line. The audit (`scripts/audit-items.mjs`) asserts the shape. When GGG still answers
"too complex" (seen around 6–8 filters), the client halves the filter list and retries,
keeping skills ahead of supports, and reports `reducedFrom` so the UI can say so.

## Mercenary warrants

The `mercenary` stat group holds 273 skills (`mercenary.skill_*`) and 266 support gems
(`mercenary.support_*`), named like `Greater More Duration (Tier 3)`. The clipboard
prints `(Tier: 3)` and one section per skill group, so the parser normalises the colon,
matches tier-aware names, and attaches supports to the skill of their section. Supports
are presence filters (no value). The same support can appear under two skills; it is
de-duplicated to one filter because our query is a single flat `and` group.

## League list

`/api/trade/data/leagues` returns every platform realm (pc, xbox, sony): 24 rows for 8
leagues. Sarn keeps `realm === 'pc'` and de-duplicates by id. The popup's league dropdown
searches the chosen league in one request and persists it as the default.

## Pseudo aggregation of resistances

`pseudo_total_elemental_resistance` is the sum over elements, so a multi-element roll
counts once per element:

| Mod | Contributes |
| --- | --- |
| `+20% to Cold Resistance` | 20 |
| `+15% to Fire and Lightning Resistances` | 30 |
| `+18% to all Elemental Resistances` | 54 |

Verified live: Thief's Torment (two all-res lines) only drops out of a pseudo search above
3 × its roll, proving the ×3 factor. Consequence: an item with 20 cold res searches
`total ≥ 16` (band floor) and therefore includes all-res and combined-res items, while an
all-res item searches `total ≥ 48` and compares against genuinely comparable rolls.
Chaos resistance stays its own aggregate.

## Gems and maps

These do not use stat filters at all. Both go through one shared search/fetch path.

**Gems** are identified by name (`type`), then narrowed by `misc_filters`:

```json
{ "type": "Empower Support",
  "filters": { "misc_filters": { "filters": {
    "gem_level": { "min": 3 }, "corrupted": { "option": "true" } } } } }
```

Level is exact (`min` = `max`) for levelled gems; a max-level gem (`Level: 3 (Max)`)
uses `min` only. Quality is a `min`. Corruption is exact.

**Maps** use `type_filters.category = map` plus `map_filters`:

```json
{ "filters": {
    "type_filters": { "filters": { "category": { "option": "map" } } },
    "map_filters": { "filters": {
      "map_tier": { "min": 11, "max": 11 },
      "map_blighted": { "option": "true" } } } } }
```

Tier comes from the printed type line. Unique maps add `name`; fixed bases
(`Shaper Guardian Map`) add `type`. Map affixes are not stat-filtered yet, so the price
is the tier/base market.

## Currency: what one costs to buy

The bulk exchange answers a different question than item search: what does **one unit
cost**. The cheapest live listing is not the answer — it can be a one-unit bait offer —
so the average from real trades comes first.

1. **poe.ninja economy overview** (primary):

```
GET https://poe.ninja/poe1/api/economy/exchange/current/overview?league=Covens&type=Oil
```

`lines[].primaryValue` is the trade-weighted average in the overview's primary currency
(chaos), `volumePrimaryValue` the hourly volume and `sparkline.totalChange` the 7-day
trend. The line id is the slug of the name (`opalescent-oil`); the category comes from
the item class and name (`Oil`, `Currency`, `Fragment`, `Fossil`, `Essence`,
`DivinationCard`, …). Their docs ask for a descriptive User-Agent and caching, so
responses are cached for 15 minutes on disk and in memory.

2. **Live offers** (fallback when ninja has no line):

```json
POST /api/trade/exchange/{league}
{ "exchange": {
    "status": { "option": "online" },
    "have": ["chaos"],            // what I pay
    "want": ["opalescent-oil"],   // what I want
    "minimum": 1 } }
```

Each result carries `listing.offers[]` with `exchange` (what the seller wants) and
`item` (what they give, plus `stock`). The price per unit is
`exchange.amount / item.amount`; the cheapest offer is the buy price. Note the body key
is `exchange`, not `query` — a `query` body returns an empty result rather than an error.
The endpoint has no working sort key and returns at most ten offers.

Exchange limits are their own: `5:15:60, 10:90:300, 30:300:1800` (the "Rate Limiting"
footer on the trade site). The limiter is seeded with them, offers are cached for two
minutes, and a cooldown above 5 s returns the rate-limited preview without sending.

## Viscera

Viscera print a slot ("Upper Limb") where other items print a base type, and their trade
type drops the tier word ("Lesser Pocked Arm" → "Pocked Arm"). The search needs **both**
the slot category and the type:

```json
{ "type": "Pocked Arm",
  "filters": { "type_filters": { "filters": { "category": { "option": "viscera.arm" } } } } }
```

Categories are `viscera.head`, `viscera.arm`, `viscera.body`, `viscera.leg`. The arm
category with type matches 2,312 listings; the body category matches zero.

### Signed rolls

Penalty/exposure stats print a signed range ("applies an extra -5(-6--4)%"); the trade stat
text uses "+#%". Range parsing keeps the sign, bounds stay negative (not clamped to 0), and
stat matching ignores the sign before a placeholder. Exposure and minion resistance lines
are excluded from the player-resistance pseudo aggregate.

## Unique jewels

- A normal unique: `name` + `type` (base).
- An **unidentified** unique has no printable name, so searching "Timeless Jewel" as a
  name is invalid. Use `type` + `type_filters.rarity = unique` +
  `misc_filters.identified = false` (135 listings for Timeless Jewel).
- **Timeless Jewel seeds** resolve to `explicit.pseudo_timeless_jewel_<akhara>` (e.g.
  `…_balbala` for "Denoted service of # dekhara in the akhara of Balbala"). The seed is
  an exact value: send `{ min: seed, max: seed }` (4195 → 8 listings).

## Wombgifts and Valdo maps

- **Wombgifts** are currency-rarity but tradeable: category `wombgift` + `type` =
  "Provisioning Wombgift" (all five names exist in GGG's item index). `ilvl` filters do
  not narrow the market, so none is sent.
- **Valdo maps** are rare maps on the fixed base `Valdo Map`: type + category `map`.
  Their rare names are not in GGG's name index ("Death Vault" → "Unknown item name"), so
  only the type is searched. Reward/area are printed properties, not filters here.

## Base item searches

Category/exact-base and fractured-only chips were removed in 0.47.1: the stats/base
switch is the only base control. Stats mode uses category for rares, exact base for
normal/magic; base mode always uses the exact base with fractured stats only.

A normal item has no affixes; its base type is the item. The popup's **stats | base**
switch sends `type: <base>` with only fractured stats (or none) in base mode
(Simplex Amulet → 3,326 listings; fractured Ezomyte Dagger → 51). Exact base is also the
default for normal and magic items; uniques use name + base; rares use category unless
"exact base" is chosen.

### Fractured base searches

Fractured mods cannot be rerolled, so "base only" keeps their stat filters. Weapons (and
other equipment) index the `(Local)` twin — a dagger's fractured attack speed is
`fractured.stat_1940865751`, not the global id. Base + fractured stat on an Ezomyte Dagger
is 51 listings versus 10,000 for the bare base.

## Maps: rolls and tier

Maps are not priced by tier alone. The query carries both:

```json
{ "filters": {
    "type_filters": { "filters": { "category": { "option": "map" } } },
    "map_filters": { "filters": {
      "map_tier": { "min": 16, "max": 16 },
      "map_iir": { "min": 124 },
      "map_packsize": { "min": 23 }
    } } },
  "stats": [{ "type": "and", "filters": [ …mod ids… ] }] }
```

- `map_iiq` / `map_iir` / `map_packsize` / `map_bonus` come from the printed properties
  (Item Quantity, Item Rarity, Monster Pack Size, Atlas Drops) and are floors.
- Mods are ordinary explicit stats; secondary lines GGG does not index (e.g. "Monsters
  steal Power, Frenzy and Endurance charges on Hit", "Players have #% less Accuracy
  Rating") simply do not become rows.
- If the bonus floors return zero, one retry drops them and keeps tier + mods; if the
  mod combination still has no listings, a second retry falls back to the tier market.
- Unique maps use `name` only: "Map (Tier 16)" is not a trade type.

## Not supported yet

Gems, currency, divination cards, maps (the parser recognises them, the pipeline
refuses them with `unsupported-kind`), and any authenticated feature.
