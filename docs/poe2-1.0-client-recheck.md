# PoE2 1.0 client recheck — build 27312575

**Date:** 2026-12-11
**Installed client:** Steam app 2694490, build `27312575`
**Previous snapshot:** build `27308842`

## Extracted data

- Bases: 5,168 — unchanged
- Gems: 2,322 — unchanged
- Unique identities: 785 — unchanged
- Unique detail records: 517 — names/classes/flavour/gold only; **no layouts**
- Game mods: 18,605 → 18,697
  - 93 added, all `domain: <unknown>`, suffix/generation entries
  - 45 changed, mostly spawn weights (`default: 1 → 0`)
  - 1 removed
- Candidate DB built from the new export has no modifier/key differences from
  production, so production was not swapped.

The new mods look like Conquerors/ascendancy/mercenary mechanics rather than
item trade modifiers. They are not imported into the item matrix.

## Campaign

`world_areas.json` is authoritative for area names. The campaign now carries
all six acts and 105 areas. Names corrected/added:

- The Dreadnought's Wake + Dreadnought (previously one "The Dreadnought")
- The Well of Souls (previously "Well of Souls")
- The Trial of Chaos + The Temple of Chaos
- Library of Kamasa
- The Excavation
- Acts 5-6: The Hideaway, All That Remains and their area names

Acts 1-4 keep their community-guide steps. Acts 5-6 have **zero objectives and
zero guide steps**; only names are asserted. No rewards or routes were invented.

## Remaining

- Unique layouts remain absent from client data.
- The 1.0 campaign guide is still not a completion tracker.
- Live price checks remain the only way to validate trade behaviour.
