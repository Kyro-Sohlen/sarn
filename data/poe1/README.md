# PoE1 data matrix

- `pob/` — Path of Building source data, used for unique definitions, modifiers,
  cluster rules and trade hashes
- `db/sarn-poe1.sqlite` — the installed matrix
- `db/build-manifest.json` — source, game version, counts and DB hash
- `db/unique-catalog.json` — trade-derived unique fallback
- Actual game data defaults to `data/poe1/game/`, overridable with
  `POE1_GAME_DATA_DIR`

## Patch-day extraction — authoritative base/item data

```powershell
.\scripts\export-poe1-game-data.ps1 -Out data\poe1\game -GameVersion 3.27.0
npm run data:poe1
npm run compare:poe1-game
npm run test:matrix
```

The extractor reads Steam `Bundles2` directly and writes normalized game JSON:
`base_items.json`, `item_classes.json`, `uniques.json`, `mods.json`,
`stats.json`, `version.txt`, and `export_report.json`.

The build uses game data for base items, classes, requirements, implicits and
original game IDs. POB remains the source for unique definitions, modifier trade
hashes and cluster templates.

## Validation

`npm run compare:poe1-game` reports:

- released game base names missing from the database
- class-name differences (usually POB singular vs game plural)
- game unique names absent from the DB/catalog
- source and DB counts

The build is atomic: it writes `sarn-poe1.build.sqlite`, then swaps it after
completing all inserts. `build-manifest.json` records source and game versions,
counts and a SHA-256 hash.
