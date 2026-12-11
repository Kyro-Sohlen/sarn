# Sarn — project instructions

Canonical global rules: `C:\AI\AI_Memory\AGENTS.md` (via `C:\AI\AGENTS.md`).
This file adds only what is specific to Sarn.

**Location:** `C:\AI\Projects\Sarn`
**Purpose:** an Electron overlay for Path of Exile 1 & 2 — campaign companion plus item price
checker. Ad-free, GPL-3.0, nothing read or written that the player did not ask for.
**Stack:** Electron 45 (CJS main/preload) + vanilla ES modules in the renderer. No bundler, no
framework, no build step.

## Invariants — do not break these

1. **No background reading.** `Client.txt` is read only when the user presses Refresh or the
   refresh hotkey. No `fs.watch`, no timers, no polling. This is the whole ToS argument.
2. **Exactly one synthetic keystroke per manual hotkey press.** Auto-copy sends Ctrl+C
   once, only when the game has focus, only after the user pressed the hotkey, and never
   in a loop. It is toggleable in Settings and documented in `Documentation/TOS-NOTES.md`.
   Nothing else is ever sent to the game.
3. **Logs and clipboard only.** Never read game memory, game files, `Content.ggpk`, or process
   state. Never scrape the trade website.
4. **Settings and downloaded data live in `%APPDATA%\Sarn`.** Never write next to the
   executable or inside the asar.
5. **The disclaimer stays visible**: "This product isn't affiliated with or endorsed by
   Grinding Gear Games in any way."

## Verify, don't assume

```powershell
npm run validate:data     # JSON shape
npm run smoke             # launches the app, drives all views, fails on blank window/JS errors
```

`npm run smoke` is the acceptance test for UI work. Read the PNGs it writes to `.smoke/` — they
are the real rendered window, not a mock. A change is not done until the smoke run passes.

## Map

| Path | What |
| --- | --- |
| `src/main/main.js` | lifecycle, hotkeys, click-through, smoke harness |
| `src/main/window.js` | window construction, bounds persistence |
| `src/main/settings.js` | defaults, validation, atomic save |
| `src/main/ipc.js` | the entire renderer-facing surface |
| `src/main/log/tail.js` | tail reader + per-game zone detection |
| `src/main/data/campaigns.js` | bundled/override JSON loading |
| `src/preload/preload.js` | contextBridge allowlist |
| `src/renderer/` | views, styles, no node access |
| `data/` | campaign JSON (external, versioned) |
| `Documentation/` | architecture, data schema, ToS notes, roadmap |
| `Memory/` | decisions, known issues, session log |

## Where to start next session

Read `Memory/HANDOFF.md` first, then `Development/TASKS.md`, `Memory/KNOWN_ISSUES.md`, and the last entry in
`Memory/SESSION_LOG.md`. The next milestone is M1 (log parsing depth: act ordering, passive
reward lines, zone history), not more UI polish.
