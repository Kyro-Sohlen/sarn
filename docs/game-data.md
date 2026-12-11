# Game data and separation

Final architecture rules for Sarn's Path of Exile 1 and Path of Exile 2 data.

## Authority

- **GGG game data is the source of truth** for base items, classes, requirements,
  implicits, modifiers, stats, gems and trade stat IDs.
- Unique **identity** comes from the GGG client. Unique **modifier definitions and
  ranges** are present in the client, but the client has no unique → modifier layout
  relation. That layout is unresolved; trade listings are observations, not a complete
  catalogue, and POB is not used. See [poe2-data-audit-1.0.md](poe2-data-audit-1.0.md).
- Path of Building may be used only as an external comparison while a GGG relation
  is genuinely absent. It is never a silent production source.
- Original game IDs are preserved in `poe1_game_ids` / `poe2_game_ids`.

## Two separate databases

| Game | Database | Engine key |
| --- | --- | --- |
| Path of Exile 1 | `data/poe1/db/sarn-poe1.sqlite` | `poe1` |
| Path of Exile 2 | `data/poe2/db/sarn-poe2.sqlite` | `poe2` |

Also game-scoped:

- trade item/static caches (`trade-items-poe1.json`, `trade-items-poe2.json`)
- trade stat caches
- unique layout caches
- icon caches
- leagues and trade endpoints
- matrix engine instance (`getEngine(game)`)

Never join, copy or infer rows across the two databases. Game-specific mechanics must be
explicitly gated; a rule that is true for PoE2 sockets is not automatically true for PoE1.

## One shared UI

There is one renderer, one window layout and one set of modifier colour rules for both
games. The PoE2 palette is the canonical one:

| Modifier | Colour |
| --- | --- |
| explicit / implicit / unique | `#8888FF` |
| rune / corruption roll | `#B0D8E8` |
| crafted / enchant | `#B4B4FF` |
| fractured | `#A29162` |
| corrupted label | `#D20000` |

The only game-dependent UI facts are data-driven (base names, skills, socket counts,
leagues), not a separate design.

## Game-specific mechanics

- PoE2 socket counts can imply corruption. PoE1 socket counts never do.
- PoE1 `Corruption Implicit` resolves in the implicit stat group.
- PoE2 `Corruption Enhancement` resolves in the enchant stat group.
- PoE2 corrupted uniques may roll outside their normal modifier range; do not clamp.
- Granted skills are shown in the item header and are an optional exact-base search,
  off by default.
- Gem variant choices are generated from `skill_gems.json` into
  `data/<game>/gem-variants.json`; searching a gem offers its base, Vaal and
  transfigured names, with the real maximum level for corruption inference.
- Socket filtering is optional, off by default, and minimum-only.

## Current migration status

- PoE2: bases, classes, gems, ordinary modifiers, stats and trade IDs come from GGG game
  data. Unique identity comes from the GGG client, but unique → modifier layouts are
  unresolved and are not populated from POB or a trade sample. The 1.0 database stays
  gated until an authoritative layout source is chosen.
- PoE1: bases and classes come from GGG game data. Ordinary modifiers and **all
  unique definitions/layouts** are POB-sourced (`data/poe1/pob/Uniques/`), not from
  the GGG client. This is why PoE1 has unique layouts and PoE2 does not: there is no
  equivalent complete PoE2 `Uniques/` export in our POB source. They are not mixed
  into the PoE2 database.
- Neither database contains rows from the other game.

## Data build

```powershell
# PoE1
.\scripts\export-poe1-game-data.ps1 -Out data\poe1\game -GameVersion 3.27.0
npm run data:poe1
npm run compare:poe1-game

# PoE2
.\scripts\export-poe2-game-data.ps1 -Out .tools\poe2-data-1.0 -GameVersion 1.0.0
$env:POE2_GAME_DATA_DIR = ".tools\poe2-data-1.0"
npm run data:poe2
npm run compare:poe2-game
```

Builds fail if actual game data is missing. The PoE2 matrix is marked `pre-1.0` until the
announced 1.0 uniques have complete modifier definitions.

## Installer builds

`npm run build:installer` / `scripts/build-installer.ps1` closes Sarn first, clears only
the current version's partial NSIS artifacts, and retries after a Windows/Defender lock.
