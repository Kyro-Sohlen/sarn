# PoE2 data matrix

The PoE2 matrix is a separate SQLite database from PoE1. Nothing in this folder
is read by the PoE1 matrix engine.

- `pob/` — exported Path of Building data, pulled from `repoe-fork/pob-data`
- `db/sarn-poe2.sqlite` — the installed matrix
- `db/build-manifest.json` — source, counts, data era and database hash
- `expected/1.0-uniques.json` — the new unique names announced for 1.0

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

POB/trade data currently available is pre-1.0. The UI warns in the PoE2 Manual
builder while the matrix era is not `1.0`.

## 1.0 update checklist

1. Wait for Path of Building or `repoe-fork/pob-data` to publish 1.0 data.
2. Run `npm run data:poe2`.
3. Confirm the audit reports `dataEra: "1.0"` and `expectedUniques: 67/67`.
4. Run `npm run test:matrix`.
5. Build and install the app; the manual warning disappears automatically.

Do not hand-edit the SQLite file. Rebuild from the source JSON so the manifest,
trade mappings and unique signatures stay consistent.
