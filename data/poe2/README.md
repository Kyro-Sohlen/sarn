# PoE2 data matrix

The PoE2 matrix is a separate SQLite database from PoE1. Nothing in this folder
is read by the PoE1 matrix engine.

- `pob/` — exported Path of Building data, used for unique definitions, gems and
  hand-maintained modifier trade hashes
- `game/` — normalized actual-game export (`base_items`, `item_classes`,
  `uniques`, `mods`); this is authoritative for base items and ordinary mods
- `db/sarn-poe2.sqlite` — the installed matrix
- `db/build-manifest.json` — source, counts, data era and database hash
- `expected/1.0-uniques.json` — the new unique names announced for 1.0
- `poe2_game_ids` — original game IDs for bases, mods, uniques and stats
- `poe2_gems` — one row per gem export entry, preserving its game id

## Rebuild

```powershell
npm run data:poe2
npm run test:matrix
```

The build writes to `sarn-poe2.build.sqlite`, verifies integrity and coverage,
then swaps it over the live database. A failed build leaves the previous
database untouched.

`dataEra` is automatic:

- `1.0` only when every expected 1.0 unique is present
- `pre-1.0` otherwise

## Preload / patch day (actual client data)

The normalized repo export normally catches up after a patch. If it lags, use
the installed client or the patch CDN:

```powershell
# Installed Steam client
.\scripts\export-poe2-game-data.ps1 -Out .tools\poe2-data-1.0 -GameVersion 1.0.0

# Or read the live patch from the CDN without waiting for the install
.\scripts\export-poe2-game-data.ps1 -CdnVersion 1.0.0 -Out .tools\poe2-data-1.0 -GameVersion 1.0.0

$env:POE2_GAME_DATA_DIR = ".tools\poe2-data-1.0"
npm run data:poe2
```

`POE2_GAME_DATA_DIR` overrides `data/poe2/game` for the build. The extractor
writes `base_items.json`, `item_classes.json`, `mods.json`, `uniques.json`,
`unique_details.json` and their minified copies, plus `export_report.json`.

## 1.0 update checklist

1. Wait for the 1.0 preload/client or the normalized game export.
2. Extract game data if the repo export is behind.
3. Run `npm run data:poe2`.
4. Confirm the audit reports `dataEra: "1.0"`, `expectedUniques: 67/67`, and no
   missing released base names.
5. Run `npm run test:matrix`, build and install the app.

Do not hand-edit the SQLite file. Rebuild from POB + game JSON so the manifest,
trade mappings, unique signatures and base pools stay consistent.
