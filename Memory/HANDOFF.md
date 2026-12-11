# Sarn handoff

**Updated:** 2026-12-11
**Feature spec:** `docs/FEATURES.md` — read this first; it is the durable list of what Sarn does and does not do.
**Repo:** `C:\AI\Projects\Sarn`
**Installed build:** 0.80.47
**Status:** active; release published.

## Recent work

- Re-extracted the installed PoE2 1.0 client (Steam build 27312575). The item
  database does not need a swap: bases/gems/uniques match; the 93 extra game
  mods are unknown-domain Conquerors/ascendancy entries, not item trade mods.
- PoE2 campaign has all six acts and 105 official area names from GGG
  `world_areas.json`. Acts 1-4 retain guidance; Acts 5-6 have names only, with
  no invented objectives or rewards.
- Corrected The Dreadnought's Wake/Dreadnought, The Well of Souls, The Trial of
  Chaos/The Temple of Chaos, and added Library of Kamasa and The Excavation.
- All windows remember positions: companion, mini tasks, S lens, price, note.
- Corruption defaults: corrupted item -> Yes, uncorrupted -> Any, non-corrupted
  checkbox -> No.
- Multi-implicit base counts and tier-null auto-selection are fixed.
- Notes/regex default to Documents\Sarn, configurable in Settings.

## Open items

- Live PoE2 soul-core price check: trade2 was down during the last test.
- PoE2 unique layouts remain absent from client data; do not fill from POB.
- Acts 5-6 have area names only; objectives/rewards still pending.
- PoE2 Acts 1-4 guidance is based on a pre-1.0 / 0.5.5-era guide; verify against
  the live 1.0 game and update areas/rewards where they differ.
- `npm run validate:data` still reports pre-existing campaign JSON errors
  (`act9`/`act10` arrays); unrelated to the PoE2 work.
- Trade API 502s were GGG maintenance; Sarn retries transient 502/503.

## Workspace note

The DSH **Sarn** workspace points at `C:\AI\Projects\Sarn`. This handoff exists so
a fresh Sarn session can continue without relying on the old chat transcript.
Older conversation remains available under the Deepseek general workspace.
