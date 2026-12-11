# Sarn Item & Modifier Matrix Database

This document is the contract for the local PoE database and the recognition
engine. It exists so data updates are inserted into defined tables instead of
becoming another pile of downloaded JSON.

## Goals

- Recognize an item from **parsed stats**, not only its copied name/header.
- Classify every stat into its exact domain and slot role.
- Preserve 100% of parsed lines during enrichment.
- No network request is required to identify the item or build filters.
- Keep PoE 1 and PoE 2 data in **two completely separate databases** selected by
  `getEngine(game)`; never join or copy rows across them.
- Keep unknown data visible as `unknown_unclassified` instead of dropping it.

## Storage

| Game | Canonical database |
| --- | --- |
| Path of Exile 1 | `data/poe1/db/sarn-poe1.sqlite` |
| Path of Exile 2 | `data/poe2/db/sarn-poe2.sqlite` |

Schema: `src/main/data/matrix/schema.sql` (shared shape, separate files and
game-scoped rows). See [game-data.md](game-data.md) for the authority and
separation rules.

| Table | Key | Purpose |
| --- | --- | --- |
| `games` | `id` | `poe1` or `poe2`; every query is scoped by it |
| `item_classes` | `(game_id, name)` | Armour, weapon, jewel, map, etc. |
| `tags` | `name` | Spawn tags such as `body_armour`, `jewel` |
| `item_bases` | `(game_id, name, sub_type)` | Base stats, class, requirements, properties; `is_synthetic` marks legacy bases absent from PoB |
| `item_base_tags` | `(base_id, tag_id)` | Many-to-many base/tag relation |
| `rarity_slot_rules` | `(game_id, category, rarity)` | Normal/magic/rare/unique slots per item category |
| `modifier_domains` | `code` | Canonical domain taxonomy |
| `modifiers` | `(game_id, key, domain_id)` | One modifier source entry |
| `modifier_texts` | `(modifier_id, normalized)` | Every printable template, indexed |
| `modifier_trade_stats` | `(modifier_id, stat_id)` | GGG trade stat mapping (hash + canonical text backfill) |
| `trade_stat_texts` | `(normalized, stat_type, stat_id)` | Canonical text → trade stat, first official ID wins |
| `base_mod_pools` | `(base_id, pool, domain_code)` | Per-base eligible counts |
| `modifier_weight_tags` | `(modifier_id, tag)` | Spawn tag weights used for exact pool eligibility |
| `base_eligible_mods` (view) | `(base_id, modifier_id)` | Exact per-base eligibility derived from tags/weights |
| `base_influences` | `(base_id, influence)` | Raw and canonical influence tags |
| `unique_items` | `(game_id, name, base_id)` | Unique identity |
| `unique_variants` | `unique_id` | Replica/Foulborn/variant definitions |
| `unique_mods` | `unique_id` | Variant-linked unique modifiers with condition, range parts and fixed/variable flag |
| `unique_signatures` | `(unique_id, normalized)` | Stat-set matching signatures |
| `cluster_rules` | `(game_id, base_name)` | Cluster size, notable and grant counts |
| `classification_aliases` | `(normalized, modifier_id)` | Manual/offline fallback aliases |

`base_mod_pools` stores counts per pool/domain, not a row for every base×mod.
Eligibility is a tag join (`weightKey`/`weightVal`) performed by the engine, so
the database stays small and updates do not explode into millions of duplicate
rows.

## Modifier domains

`modifier_domains` contains:

- `explicit_prefix`, `explicit_suffix`, `unique_explicit`
- `base_implicit`, `synthesised_implicit`, `corrupted_implicit`
- `fractured`, `crafted`, `veiled`, `enchant`
- `foulborn`, `scourge`, `delve_implicit`
- `eldritch_searing`, `eldritch_eater`
- `influence_shaper`, `influence_elder`, `influence_crusader`,
  `influence_redeemer`, `influence_hunter`, `influence_warlord`
- `cluster_enchant`, `cluster_notable`
- `socketed_gem_or_rune`
- `scalability`, `map` (metadata domains)
- `unknown_unclassified`

`modifiers.origin` records the source domain file (`ModFoulborn`, `ModExplicit`,
`ModImplicit`, …) separately from the semantic domain. A Foulborn support gem
line therefore has domain `socketed_gem_or_rune` and origin `ModFoulborn`.

## Multi-roll modifiers

`modifiers.multi_roll` is set when a source entry has more than one stat text or
stat order entry. `modifier_texts` keeps every template. Extra-roll mechanics
that are not ordinary affixes (cluster passive counts, notable counts, small
passive grants, synthesised implicits, double corruption) live in
`cluster_rules` or in the corresponding special domain; they are never folded
into an explicit prefix/suffix.

## Ingestion

Run:

```bash
npm run data:update
```

Pipeline:

1. `scripts/pull-poe-data.mjs` discovers every `Bases/`, `Uniques/`,
   `ClusterJewels.json` and `Mod*.json` file from the pinned PoB data repository.
2. `scripts/build-poe-matrix.mjs` builds the JSON mirror and summary pools.
3. `scripts/build-matrix-db.mjs` creates the SQLite matrix.
4. `scripts/build-mod-aliases.mjs` and `scripts/build-mod-categories.mjs`
   rebuild offline classification fallbacks.
5. `scripts/poe-mod-taxonomy.mjs` writes domain counts.
6. Audits validate counts, foreign keys, missing text/pools and unknown domains.

New files are inserted by domain and `game_id`; an unknown domain becomes
`unknown_unclassified` and appears in the audit instead of being silently
discarded.

## Recognition algorithm

`src/main/data/matrix/engine.js` — `MatrixEngine.recognize(item)`:

1. **Snapshot** all parsed mods. Enrichment creates copies; text, values,
   bounds, labels and order are never changed in the input item.
2. **Resolve base** from `baseType`, stripping variant prefixes such as
   `Vestigial`/`Foulborn`.
3. **Classify every stat**:
   - normalize numbers/ranges to `#`;
   - look up `modifier_texts.normalized`;
   - choose a candidate using the parsed type and item variant;
   - attach domain, origin, confidence, multi-roll and the preferred trade stat
     ID.

   Trade IDs are canonicalized through `trade_stat_texts` by
   `(normalized text, stat type)`, using the first official table entry. This
   avoids legacy duplicate IDs such as the old Chance to Dodge stat sharing the
   display text of Spell Suppression.
4. **Score unique candidates** sharing the same base:
   - each candidate has a set of normalized signatures;
   - score = precision against all present stats + capped recall;
   - a small name prior is used only as a tiebreaker;
   - require at least two hits and ≥45% precision;
   - if the item is a special variant (`foulborn`, `vestigial`, `replica`),
     do not override it with a candidate from the normal unique pool.
5. **Return** base info, pools, rarity rules, candidate list, selected unique and
   per-stat classifications.

Every unresolved line stays in `stats` with domain `unknown_unclassified`.

## Ambiguous base example

`Harlequin Mask` is shared by Farrul's Bite, Mind of the Council and The
Unblinking Eye. The engine does not trust a header. It compares all present
stats against `unique_signatures`; the highest precision wins. A wrong name in
the test is intentionally ignored.

## Downstream integration

`priceCheck` calls `engine.recognize(item)` before any trade request. It:

- corrects the unique name only when the stat score is confident;
- attaches `mod.matrix = { domain, origin, multiRoll, tradeStatId }`;
- keeps every parsed line and value intact;
- uses the classified trade stat when one exists;
- streams the recognized item to the popup before the trade search starts.

## Indexing and performance

Hot-path indexes:

- `idx_modifier_texts_normalized` — exact stat-template classification
- `idx_item_bases_name_nocase` — base lookup
- `idx_unique_items_base` — shared-base unique candidate lookup
- `idx_unique_items_name_nocase` — name fallback
- `idx_unique_mods_normalized`, `unique_signatures` primary key — signature scoring
- `modifier_trade_stats` primary key — trade stat lookup per modifier
- `base_mod_pools` primary key — per-base pool summary

The engine opens the database read-only with `mmap_size=256MB`,
`cache_size=32MB` and memory temp storage. Measured locally:

- open: ~2 ms
- full Harlequin recognition (base + 4 stats + 3 unique candidates): ~12 ms

The trade search is a separate network step and does not gate recognition.

## Fixed and conditional uniques

`unique_mods` stores every unique modifier with:

- `condition` — the “While your … you gain:” line, when present
- `min_value` / `max_value` — numeric roll range when the definition has one
- `variable` — 1 when the modifier can roll a range

`MatrixEngine.uniqueDetails(id)` returns the full structured row set and a
`fixed` flag. A unique is fixed only when it has modifier rows and none of them
can roll a range. Fixed uniques search by name/base; variable uniques keep their
stat filters.

Pure Talent and Replica Pure Talent are both fixed and conditional. Their
condition lines attach to the seven effects in the parser, so no condition line
becomes a fake filter.

## Base stats

`item_bases` stores queryable armour/evasion/energy-shield/ward ranges, block
chance, movement penalty, weapon damage/attack speed/crit/range, requirements,
socket limit, base implicit and implicit IDs, tags and the full raw
`properties_json`. Spawn eligibility is exact through `modifier_weight_tags` and
the `base_eligible_mods` view.

Experimental bases (`experimental_base` tag, 63 bases) are searched by exact base
for rare items. Their base implicit is part of the base identity, not a
throwaway stat filter.

## Source limitations

- PoB’s current export does not include base drop levels. `drop_level` stays NULL
  rather than being guessed.
- Some legacy, scalability and combined unique modifiers have no 1:1 trade stat.
  Unmapped rows stay in `modifiers` and are counted in the audit; trade IDs are
  never fabricated.
- Two legacy bases not present in the export are inserted as synthetic rows and
  flagged `is_synthetic=1`: Maelström Staff and Mycelium Core.
- The source contains one malformed unique entry (`Item Class: Jewels`); it is
  skipped during ingestion.
- PoE 2 data is not ingested yet. The schema is game-scoped; PoE 2 will use a
  separate `sarn-poe2.sqlite` with the same tables.

## Tests

`npm run test:matrix` covers:

- shared-base unique disambiguation with a deliberately wrong name;
- Foulborn support classification and exact trade stat;
- cluster enchant vs notable separation;
- unknown stats preserved;
- base/rarity/pool matrix access;
- no mutation of parsed mods.

`npm run data:update` ends with `matrix-db-audit.mjs`, which must report
`problems 0` before a release.
