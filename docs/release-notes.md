# Public release notes

GitHub release notes are player-facing only. They answer:

- What can the player do now?
- What was broken and is fixed?
- What behaviour changed?

## Do not publish

- POB / Path of Building
- game-data export / extraction / import
- matrix, database, schema, cache, pipeline, tooling
- atomic builds, hashes, manifests, integrity checks, coverage gates
- source commits, counts, tests, internal file paths
- implementation explanations or migration details

Those belong in internal notes under `.smoke/` or `docs/`.

## Format

- Title: `Sarn <version>` or `Sarn <version> — <short feature>`
- 2–5 short bullets
- Plain language, no numbers unless they describe the game
- No installation instructions, no test results, no internal names

## Examples

Good:

```text
Sarn 0.79.8

- Refreshed Path of Exile 1 item coverage with current base items and names.
- More Path of Exile 2 items, gems and modifiers are now recognised.
- General accuracy improvements for both games.
```

Bad:

```text
- Rebuilt the PoE2 SQLite matrix atomically with a 67-unique coverage gate.
- Imported game-data exports and preserved game IDs.
```
