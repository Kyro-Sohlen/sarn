# PoE2 unique catalog — remediation plan

**Status:** proposed; no fake data imported
**Current:** 517 GGG unique identities known; 29 `INCOMPLETE` placeholders removed; 65 GGG names absent from the legacy manual `unique_items` table.

## Why PoE1 worked and PoE2 does not

PoE1 unique layouts are **not** from GGG game files either. They come from
`data/poe1/pob/Uniques/` in the vendored Path of Building data. PoE1 bases/classes
come from GGG data; POB supplies the unique name → base → modifier layout relation.

For PoE2, our POB source **does** have a `Uniques/` directory, but it is partial:

- `body.json` 72, `helmet.json` 53, `ring.json` 38, `gloves.json` 37
- `dagger.json`, `axe.json`, `sword.json`, `claw.json`, `flail.json`,
  `soulcore.json`, `tincture.json` — **0 entries**
- total unique layout entries: ~455, not the 517 client identities

The current `PathOfBuildingCommunity/PathOfBuilding-PoE2` `dev` tree
(pushed 2026-12-11 21:22) still has empty `dagger.lua`, `axe.lua`, `sword.lua`,
`claw.lua` and `flail.lua`. This is not just a stale local checkout.

So this is not a regression in the PoE2 exporter; the source that made PoE1 work
exists for PoE2, but is incomplete, and the missing classes are exactly the ones
that produced the placeholders.

## What the client actually provides

The installed 1.0 client (`27312575`) has:

- `uniques.json` / `unique_details.json`: **name, item class, visual identity, flavour, gold/origin**
- `UniqueStashLayout`: stash layout only — no item base
- no table linking a unique name to its base item
- no table linking a unique name to its modifier layout

So the client is authoritative for **identity**, but not for **base** or **layout**. That is why 29 placeholder rows existed and why 65 names still cannot be inserted honestly by guessing.

`base_version` and `renamed_version` are null for all 517 uniques.

## What can be recovered from the client now

Unique art identity maps a subset of names to bases by stripping `Unique` from the visual ID and matching a base visual. For the 65 missing names this gives **22 bases**. The other **43** need an external observation.

This is a one-time identity mapping, not a complete layout solution.

## Recommended source hierarchy

1. **GGG client**
   - unique name, class, visual identity, gold/origin
   - authoritative for identity only

2. **Live copied unique from the game**
   - exact base, actual modifier lines, actual rolls
   - source: `observed-live`
   - strongest source for a specific copy

3. **Official trade API, targeted by unique name**
   - one lookup per missing unique, not a crawl
   - gives the base type and observed listing modifiers
   - source: `trade-sample`
   - never treat one listing as the complete range set

4. **Community data (PoE2DB / PoB)**
   - candidate base/layout only
   - source: `community`
   - must be labelled in UI, never silently merged as GGG data

## Schema

Keep identity and layout separate:

```text
unique_identities
  id, game_id, name, item_class, base_id,
  source, confidence, verified_at

unique_layouts
  id, unique_id, base_id, variant,
  fixed, source, confidence, verified_at

unique_layout_mods
  id, layout_id, text, min_value, max_value,
  stat_ids_json, implicit, source
```

Existing `unique_items` / `unique_variants` / `unique_mods` can hold this, but needs provenance columns (or an overlay table). Do not overwrite `ggg_unique_identities`.

## Steps

### Phase 1 — identity (fast, safe)

1. Map the 22 visual-matching names to bases from the client.
2. For the remaining 43, do a **targeted official trade lookup by name**:
   - search unique name
   - read one listing's `baseType`
   - store name/base/class with source `trade-sample`
   - rate-limited, one pass, no bulk crawling
3. Insert the 65 identities into the manual catalog.
4. Manual picker can show all 517 identities; **builder is enabled only when a base and layout exist**.

Acceptance:

- 517 identities present
- zero `INCOMPLETE`
- every new row has source + verified date
- no duplicate name/base pairs
- manual search finds each name

### Phase 2 — layouts (slow, verified)

For each identity without a layout:

1. Prefer a **live copied unique** (Alt+Q / manual paste): exact base + actual mods.
2. If unavailable, use a community layout as a **candidate**, marked `community`.
3. For fixed uniques, one known copy is enough to establish fixed lines.
4. For variable uniques, ranges need GGG/community data or several observations; do not infer a full range from one listing.
5. Only then enable the manual builder for that unique.

Acceptance:

- fixed/variable flags are explicit
- ranges have a source
- manual builder never invents missing lines
- price-by-name works even when layout is unknown

### Phase 3 — UI

- Identity-only uniques appear in search with a **base unknown** / **layout pending** badge.
- Builder button disabled until identity + layout are complete.
- Community/trade-sourced data is visibly labelled.
- No “recommended supports” or build-planner UI.

## Why not use the trade API as a database crawl

- It only exposes listings, not every base/mod/roll.
- It is biased toward what is currently for sale.
- Bulk harvesting violates Sarn's on-demand design.
- A targeted lookup for 65 names is acceptable; a catalog scrape is not.

## Immediate next action

Start Phase 1 only: 22 visual matches + 43 targeted trade identity lookups. Do not import layouts from listings.
