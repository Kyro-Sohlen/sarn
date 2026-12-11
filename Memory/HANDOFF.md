# Sarn handoff

**Updated:** 2026-12-11
**Repo:** `C:\AI\Projects\Sarn`
**Installed build:** 0.80.32
**Status:** active; release published.

## Recent work

- PoE2 Acts 1-4 area guidance is bundled: 4 acts, 75 zones, with actions,
  bosses, quest items and permanent rewards. It is read-only guidance, not
  completion tracking; `verified: false` and the notes mark it as pre-1.0.
- Acts 5-6 are intentionally absent until reliable data is available.
- Foulborn/Vestigial uniques use the real trade name plus the correct variant flag.
- Soul Core items route through the Soul Core trade category; socketed soul-core
  effects remain in GGG's rune stat group.
- Listing modifier text uses game colours; labels are after the stat and show on
  hover. Corrupted items show a red `Corrupted` footer.
- T3-or-better rare rolls auto-select; mana, attributes and stun stay off.
- T1 rare/unique rolls within 10% of max use the checkbox highlight; the `!`
  marker was removed.
- Unique auto-selection: variable rolls at 70%+ of max, choice/variable unique
  stats, fixed unique lines off.
- Unticking a corrupted modifier no longer forces a corrupted-only search.
- Wrapped unique modifiers (e.g. The Taming) stay one full multi-line filter.
- Rare modifier order: implicit, prefixes, suffixes, crafted.
- Notes/regex default to Documents\Sarn, configurable in Settings.
- UI text softened; companion area heading is one compact line; towns use a
  generic vendor/stash message.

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
