# PoE2 1.0 data provenance audit

**Date:** 2026-12-11
**Scope:** Freshly extracted Path of Exile 2 1.0 client files from the Steam install.
**Rule:** No PoB, trade API, community database, or existing Sarn data was used to fill gaps.

## Inputs

| Item | Value |
| --- | --- |
| Steam build | `27308842` |
| Game version | `1.0.0` |
| Game data path | `C:\Program Files (x86)\Steam\steamapps\common\Path of Exile 2` |
| Raw DAT export | `.tools\poe2-tables-1.0` — **1,010 tables written, 0 failed**; 95 tables left out because dat-schema has no layout for them |
| Raw inventory | `.tools\poe2-audit\inventory.json` (1,011 JSON files including the export report) |
| Database | **not modified**; verified pre-1.0 DB restored after the experimental build |

### Export completeness

`export_report.json` records:

- `tables_written`: **1,010**
- `tables_failed`: **[]**
- `tables_left_out`: **95**, all `status: "no schema"` (`dat-schema does not describe it`)

This was a completed export, not a truncated one. The commands that were stopped were
`--ls` directory listings, which hang while scanning the full index; no table export was
stopped due to size. The semantic `characters` failure is a separate schema mismatch and
is not used here.

Only one skipped table has “unique” in its name:

- `uniquesoulentrapment` — no schema; it is not a unique modifier layout table.

Some skipped tables are mobile/conqueror/credit/UI data. The audit therefore says “no
layout found in the 1,010 described tables”; it does not claim the 95 schema-less tables
can never contain something useful.

The full semantic export has one unrelated schema failure: `characters`
(672-byte rows vs 640-byte schema). It is not used by the unique audit. The
required matrix tables and all raw DAT tables exported successfully.

## Unique identity data — present

| Table / file | Rows | Fields relevant to uniques |
| --- | ---: | --- |
| `uniques.json` (semantic) | 517 | `name`, `item_class`, visual identity, dimensions, `renamed_version`, `base_version` |
| `unique_details.json` (semantic) | 517 | `name`, `item_class`, flavour, gold price, origin, jewel limit, mages legacy |
| `UniqueStashLayout.json` (raw) | 517 | unique name, visual identity, stash category, dimensions, alternate-art flag |
| `UniqueStashTypes.json` (raw) | 34 | stash category name/order/counts |
| `UniqueGoldPrices.json` (raw) | 631 | name → gold price |
| `UniqueOrigins.json` (raw) | 137 | name → origin |
| `UniqueJewelLimits.json` (raw) | 13 | jewel name → limit |

Distinct unique names: **509**. The extra rows are variants:
`Grip of Kulemak` ×5, `Grand Spectrum` ×3, `Guiding Palm` ×3.

**Present and authoritative:** unique names, item class, artwork, dimensions,
stash category, flavour text, gold price, origin, jewel limit.

**Not present:** a unique base-type field. `item_class` is only the broad class
(`Body Armour`, `Wand`, etc.), not the base type. `UniqueStashTypes` is also a
stash category, not an item base.

## Unique bases — not explicitly present

- `uniques.json` has no `base_type` / base reference.
- `unique_details.json` has only `item_class`.
- `UniqueStashLayout` references `Words` (name), `ItemVisualIdentity` (art) and
  `UniqueStashTypes` (category). It has no base-item foreign key.
- `BaseItemTypes` has 5,921 rows and no foreign key to unique names.
- Sample unique visual identities (`FourUniqueBodyStr1`, `FourUniqueBodyStr2`,
  `FourUniqueOneHandSword1b`) have **0** matching `BaseItemTypes` rows by visual id.
- 345 base rows contain “Unique” in their metadata id/name, but these are mostly
  currencies, quest books and unique-base variants; there is no authoritative
  unique → base relation.

**Conclusion:** exact unique base types are **not present as a direct relation** in the
client data. This does not prove every individual base is impossible to derive from
class + visual + other metadata; that needs a separate evidence pass over all 517
uniques. No derivation was used for this audit.

## Unique modifier definitions — present, but unassigned

The client contains unique-generation modifier records:

| Query | Count |
| --- | ---: |
| `Mods` rows | 18,605 |
| `GenerationType = UNIQUE` | **11,691** |
| Id starts with `Unique` | **3,719** |
| Unique-generation rows with a name | 1,278 |
| Unique-generation rows with spawn tags | 1,613 |

Each record includes stat references, `StatNValue` ranges, level, mod type,
families, tags, and generation type.

**These definitions are real GGG client data and are preserved in the audit.** They are
not discarded merely because their unique-item assignment is missing.

**However:** there is no unique-item foreign key on these rows. `Name` is empty
for most of them; it is the affix name, not the unique item name.

### Searches for an assignment/layout relation

| Search | Result |
| --- | --- |
| Any table containing a unique name plus mod ids | only identity tables (`UniqueStashLayout`, `UniqueGoldPrices`, `UniqueOrigins`, etc.) |
| Any reference to `UniqueIncreasedLife15` | `Mods.json` itself + `Incursion2MutatedUniqueModsClient.json` |
| `UniqueStashLayout` mod fields | none |
| `uniques.json` mod fields | none |
| `unique_details.json` mod fields | none |
| `Incursion2MutatedUniqueModsClient` | 1 special row (`OriginalMods` list), not a per-unique catalogue |
| `UniqueChests.ModsKeys` | chest modifiers only, not wearable uniques |
| `UniqueMagesLegacy` | 14 legacy jewel stat entries, not layouts |

**Conclusion:** unique modifier **definitions and ranges are present**, but the
**unique item → modifier layout / variant mapping is genuinely absent** from the
client DAT export.

## Variants

Variant identity metadata exists:

- `uniques.json`: `renamed_version`, `base_version`, alternate-art flag.
- `UniqueStashLayout`: `IsAlternateArt`, dimensions.
- Duplicate unique names (Grip of Kulemak, Grand Spectrum, Guiding Palm).

Variant **modifier layouts** are not present.

## Binary / non-DAT assets

- All 1,010 described DAT tables were exported; no described table references the
  unique layout. The 95 schema-less tables are recorded above; the only unique-named
  one is `uniquesoulentrapment`, which is not a layout relation.
- `export-pob` (the extractor’s own PoB-format export) explicitly lists
  `Uniques` as **not game data**: “unique items PoB writes by hand; the game
  keeps them on the server.”
- Art/audio assets contain visuals, not modifier assignments.

No hidden structured unique layout was found in the client files.

## Provenance summary

| Information | Status | Source |
| --- | --- | --- |
| Unique names | **present** | GGG client |
| Unique item class | **present** | GGG client |
| Unique artwork / dimensions | **present** | GGG client |
| Unique flavour / gold / origin / jewel limit | **present** | GGG client |
| Unique modifier definitions and ranges | **present, unassigned** | GGG client |
| Unique → modifier layout | **absent** | — |
| Unique → base type | **absent as a relation** | — |
| Variant → modifier layout | **absent** | — |
| Complete unique catalogue with rolls | **not derivable from client data alone** | — |

## What this means for Sarn

The previous assumption that client data contains complete unique layouts is
false. The correct no-fallback position is:

1. Build bases, classes, stats, ordinary modifiers and gems from GGG client data.
2. Keep unique identity data from the GGG client.
3. Do **not** populate unique modifier layouts from PoB or from trade listings
   as if they were a complete catalogue.
4. Mark the unique layout as **unresolved** until an authoritative source is
   chosen and verified.
5. Do **not** use the trade API as a complete unique database: it exposes
   individual listings, not every unique's full possible modifier set, variants
   and roll boundaries.

The experimental 1.0 DB build was not kept. The verified database was restored
and remains unchanged.
