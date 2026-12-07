# Campaign data schema (v1)

Two files, one per game, in `data/`. Loaded by `src/main/data/campaigns.js`:

1. `%APPDATA%\Sarn\data\<file>` — downloaded by the updater, wins
2. `<app>/data/<file>` — bundled fallback

A broken override falls back to the bundled copy instead of blanking the app.

## Shape

```jsonc
{
  "schemaVersion": 1,
  "game": "poe1",              // "poe1" | "poe2"
  "dataVersion": "0.1.0-sample", // shown in the UI, compared by the updater
  "league": null,              // league the data was curated for, or null
  "verified": false,           // false = placeholder, UI says so
  "updated": "2026-12-07",
  "notes": "why this file looks the way it does",
  "acts": [
    {
      "id": "act1",
      "name": "Act 1",
      "zones": [
        { "name": "The Twilight Strand" },
        { "name": "Lioneye's Watch", "town": true },
        { "name": "The Lower Prison", "trial": true }
      ],
      "quests": [
        {
          "id": "a1.enemy-at-the-gate",
          "name": "Enemy at the Gate",
          "zone": "The Twilight Strand",
          "reward": { "type": "gem" },
          "verified": false
        },
        {
          "id": "a1.dweller-of-the-deep",
          "name": "The Dweller of the Deep",
          "zone": "The Flooded Depths",
          "reward": { "type": "passive", "amount": 1 },
          "verified": false
        }
      ],
      "trials": []
    }
  ]
}
```

### Field rules

- `zones[].name` must match the string the game logs, because matching is by normalised name
  (lowercase, non-alphanumerics collapsed). See `Documentation/TOS-NOTES.md` for the exact log
  lines per game.
- `quests[].id` must be stable forever — it is the key in the user's saved progress. Renaming an
  id silently un-ticks a quest.
- `reward.type` ∈ `passive | gem | respec | item | none`. `passive` requires an integer `amount`.
- `verified` sits at both file and quest level. Anything unverified must not be presented as fact.
- `trials` is reserved for ascendancy data; PoE 1 fills it per act, PoE 2 will not (its
  ascendancy path is Sekhemas / Chaos, not per-act Labyrinth trials).

## Why PoE 2 gets its own shape

PoE 2 has no per-act Labyrinth trials, different reward sources, and — verified against a real
0.5.x log — does not write `You have entered …` zone lines at all. Its data is not a copy of
PoE 1's with names swapped.

## Validation

`npm run validate:data` enforces the above, warns on duplicate zones, missing `verified` flags,
and an empty PoE 2 file. Exit code 1 on error.

## Versioning and updates (M5)

`version.json` will carry `dataVersion` plus per-game URLs and sha256 sums. Downloaded files are
written to `%APPDATA%\Sarn\data\`, never into the application directory.
