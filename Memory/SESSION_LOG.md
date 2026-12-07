# Session log

## 2026-12-07 — M0: scaffold to a verified overlay

**Built:** Electron 45 app at `C:\AI\Projects\Sarn`. Main/preload/renderer split, frameless
transparent always-on-top window, rail navigation (Companion / Price check / Settings), settings
persistence in userData, global hotkeys with conflict reporting, click-through toggle with `Esc`
escape, Client.txt tail reader with per-game zone detection, campaign JSON loader with userData
override, data validator, smoke harness.

**Verified (not assumed):**

- `npm run validate:data` → `ok 2 file(s) valid, 1 warning(s)` (the warning is the intentionally
  empty PoE 2 file).
- `npm start -- --smoke` → `SMOKE_OK`, six captures at 420×780, 0 renderer errors, 0 hotkey
  conflicts after changing the visibility hotkey off `Ctrl+Shift+S`.
- Refresh against the real PoE 1 log: zone `Lioneye's Watch`, matched to Act 1 in the campaign
  JSON, `13 MB · 953 tail lines`, card shows `read 19h ago`.
- Click-through: status bar flips to "Click-through on — clicks pass to the game", dot turns
  brass, rail button highlights. Toggled back cleanly.
- Renderer screenshots inspected: feed, price, settings, click-through, refreshed, PoE 2.

**Bugs found by the harness and fixed in-session:**

- The smoke run reopened on whatever view the previous run left behind (last-view persistence
  working as designed, harness assuming otherwise). Harness now pins the feed first.
- Switching game profile left the previous game's Client.txt readout on screen
  ("Read 13 MB" while on the PoE 2 profile). `ctx.log` is now cleared on profile change.
- PoE 2 with an empty campaign file showed a bare "Checklist" card; it now shows a "Campaign
  data — empty" card that explains itself.

**Discovered (changed the plan):**

- PoE 2 writes **no** `You have entered` lines. Zone detection for PoE 2 must use
  `[SCENE] Set Source [X]`. Implemented immediately; both games now resolve a real zone.
- `/passives` output is not logged at all. Quest tracking will key off
  `You have received a Passive Skill Point.` instead (D-005).
- `Ctrl+Shift+S` is already taken on this machine — caught by the conflict check at runtime.
- Electron 45 has no postinstall; the binary downloads on first `require`.
  `ELECTRON_RUN_AS_NODE=1` is set in this shell and must be cleared or the app runs as Node.

**Not started:** trade API, item parser, real campaign data, PoE 2 data, updater, packaging.
