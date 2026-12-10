# Local Path of Exile item database

Source: `repoe-fork/pob-data` (Path of Building's current data export).

- Commit: `ca762e000a8c41af4d2ad887411641dee8b6192d`
- Commit date: 2026-12-09
- Downloaded: 2026-12-09
- Raw records: 59,764 across 24 mod files
- JSON matrix: **56,070 actual mod entries** (the rest are non-mod map/scalability metadata)
- Runtime SQLite matrix: **56,247 modifiers across 27 domains** (includes generated cluster templates)
- Item bases: **1,108** (1,106 source bases + 2 explicitly flagged synthetic bases)
- Experimental bases: **63**, all with stored base implicits and exact-base rare searches
- Unique items: **1,326** (one malformed source entry skipped)
- Unique modifiers: **18,761** structured rows, including variant-specific links, conditions, min/max and parts
- Trade-stat links: **118,899** across explicit, implicit, fractured, crafted, scourge and enchant
- Canonical trade-stat templates: **18,678**
- Rarity rules: **35** category/rarity rows
- Base spawn weights: **73,992** tag-weight rows
- Exact base eligibility view: **2,069,616** base/mod rows
- Base influences: Shaper, Elder, Crusader, Hunter, Redeemer, Warlord plus Cleansing and Tangle tags
- Contents: 1,106 base items, 1,327 unique definitions, 3 cluster sizes
- Mod aliases: 7,199 unambiguous text → trade-stat mappings
- Mod categories: 7,525 normalized templates classified by domain
- Mod audit: 30,153 trade-hash matches, 4,919 text matches, 20,998 legacy/untradeable, 727 ambiguous omitted
- Influence domains covered: Shaper, Elder, Crusader, Hunter, Redeemer, Warlord, Searing Exarch, Eater of Worlds

## Runtime matrix

`data/poe1/db/sarn-poe1.sqlite` is the canonical relational database used by
`src/main/data/matrix/engine.js`. Tables and the recognition algorithm are
documented in `docs/matrix-database.md`.

Every item base is tagged; every unique has a base. Two legacy bases absent from
the current PoB export (`Maelström Staff`, `Mycelium Core`) are synthetic rows
flagged with `is_synthetic=1`. PoB’s export does not contain drop levels, so
`drop_level` is intentionally NULL rather than guessed; required levels are
present (0 means no requirement).

## JSON mirror

- `db/schema.json` — schema version, source commit, counts and table map
- `db/items.json` — base items, classes, tags, requirements
- `db/uniques.json` — unique name, base, variants, raw definition
- `db/mods.json` — every mod keyed with domain, affix type, influence, generation, level, tags, weights, trade hashes, stat text and multi-roll flag
- `db/clusters.json` — cluster sizes, notables and small-passive grants
- `db/rarities.json` — normal/magic/rare/jewel/cluster/flask affix slots
- `db/pools.json` — each base’s eligible prefix/suffix/implicit counts, influence counts, special generations and multi-roll count

`eligibleMods(base, { rarity, ilvl, influences })` returns the exact prefix,
suffix, implicit and special mod pools for that base. `poolSummary(base)` reads
the precomputed matrix row.

The updater inserts new data through these tables:

```bash
node scripts/update-poe-data.mjs
```

That runs: download → rebuild JSON mirror → rebuild SQLite matrix → aliases → categories → taxonomy → audits.

`src/main/data/poe-db.js` loads the JSON mirror for bulk item/mod pools.
`src/main/data/matrix/engine.js` loads the SQLite matrix for immediate
classification and unique disambiguation.
- Mod pools include spawn tags, level requirements, affix type and trade hashes.

Layout:

- `Bases/*.json` — every base item with class, tags and requirements
- `Uniques/*.json` — unique layouts and ranges
- `ClusterJewels.json` — cluster sizes, notable indices and small-passive grants
- `Mod*.json` — item, explicit, implicit, jewel, cluster and Foulborn mod pools
- `meta.json` — source commit and original file sizes

`src/main/data/poe-db.js` loads this lazily. `scripts/poe-data-audit.mjs` checks
counts and can be extended to verify a specific base/mod pool.

Rebuild the offline mod aliases with `node scripts/build-mod-aliases.mjs`; this
uses the cached trade stat table and makes no web requests. Ambiguous mappings
are deliberately omitted rather than guessed.

Refresh with `node scripts/pull-poe-data.mjs`.
