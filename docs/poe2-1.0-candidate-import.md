# PoE2 1.0 candidate import

**Date:** 2026-12-11
**Status:** local candidate only — production DB untouched.

## Inputs

- GGG PoE2 1.0 Steam build `27308842`
- semantic tables: `.tools\poe2-data-1.0`
- full unique details: `.tools\poe2-1.0-unique-details`
- raw DAT tables: `.tools\poe2-tables-1.0` (1,010 written, 0 failed)

## Candidate database

`.tools\poe2-candidate-1.0.sqlite`

| Data | Count |
| --- | ---: |
| item bases | 5,168 |
| gems | 2,322 |
| modifiers | 13,878 |
| GGG game unique IDs | 517 |
| GGG unique identity rows | 517 |
| distinct unique names | 509 |
| GGG unique modifier definitions | **11,691** |
| stats | 30,148 |

Additional provenance tables:

- `ggg_unique_identities` — one row per raw unique identity (517), including duplicate
  variants; combines `uniques.json`, `unique_details` and `UniqueStashLayout`
- `ggg_unique_mod_definitions` — 11,691 `generation_type = unique` definitions with
  text, stat IDs, min/max values and raw JSON
- `ggg_provenance` — source build and explicit “unique layouts absent” status

Gem variants: `.tools\poe2-gem-variants-1.0.json` (1,414 entries).

## Local checks

- SQLite `PRAGMA integrity_check`: `ok`
- base search resolves 1.0 bases
- unique identity search resolves names
- gem search resolves 1.0 gems and transfigured variants
- no trade request was made; trade is down

## What is not done

- Production DB is **not swapped**.
- The candidate still contains legacy unique tables used by the current app; the new GGG
  unique identity/definition tables are separate and explicitly marked.
- Unique → layout and unique → exact base remain absent from the client.
- The name-first/layout-optional unique path still needs implementation and testing.

Report: `docs\poe2-data-audit-1.0.md`.
