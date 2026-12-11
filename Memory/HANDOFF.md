# Sarn handoff

**Updated:** 2026-12-11
**Repo:** `C:\AI\Projects\Sarn`
**Installed build:** 0.80.15
**Status:** active; release published.

## Recent work

- Foulborn/Vestigial uniques use the real trade name plus the correct variant flag.
- Soul Core items route through the Soul Core trade category; socketed soul-core
  effects remain in GGG's rune stat group.
- Listing modifier text uses game colours; labels are after the stat and show on
  hover. Corrupted items show a red `Corrupted` footer.
- T3-or-better rare rolls auto-select; mana and attributes stay off.
- T1 rare rolls within 10% of max show a gold `!`; unique rolls use the same
  10%-of-max rule because they have no tiers.
- Unique auto-selection: variable rolls at 70%+ of max, choice/variable unique
  stats, fixed unique lines off.
- Unticking a corrupted modifier no longer forces a corrupted-only search.
- Wrapped unique modifiers (e.g. The Taming) stay one full multi-line filter.
- Rare modifier order: implicit, prefixes, suffixes, crafted.

## Open items

- Live PoE2 soul-core price check: trade2 was down during the last test.
- PoE2 unique name → layout/base relations remain unresolved; do not fill from POB.
- `npm run validate:data` still reports pre-existing campaign JSON errors
  (`act9`/`act10` arrays); unrelated to the recent UI work.
- Trade API 502s were GGG maintenance; Sarn retries transient 502/503.

## Workspace note

The DSH **Sarn** workspace points at `C:\AI\Projects\Sarn`. This handoff exists so
a fresh Sarn session can continue without relying on the old chat transcript.
Older conversation remains available under the Deepseek general workspace.
