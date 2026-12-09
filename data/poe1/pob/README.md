# Local Path of Exile item database

Source: `repoe-fork/pob-data` (Path of Building's current data export).

- Commit: `ca762e000a8c41af4d2ad887411641dee8b6192d`
- Commit date: 2026-12-09
- Downloaded: 2026-12-09
- Contents: 1,106 base items, 1,327 unique definitions, 3 cluster sizes, 59,764 mods across 24 domains
- Mod aliases: 7,199 unambiguous text → trade-stat mappings
- Mod categories: 7,525 normalized templates classified by domain
- Mod audit: 30,153 trade-hash matches, 4,919 text matches, 20,998 legacy/untradeable, 727 ambiguous omitted
- Influence domains covered: Shaper, Elder, Crusader, Hunter, Redeemer, Warlord, Searing Exarch, Eater of Worlds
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
