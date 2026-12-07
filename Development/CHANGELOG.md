# Changelog

## 0.1.0 — 2026-12-07 — M0

First runnable build. Not a release; version number exists so the UI and settings have something
to show.

**Added**

- Electron 45 application, frameless transparent always-on-top overlay (420×780, right-docked,
  bounds persisted).
- Left rail navigation with three views: Companion feed, Price check, Settings.
- Global hotkeys: `Ctrl+Shift+Space` click-through, `Ctrl+Shift+H` show/hide,
  `Ctrl+Shift+R` refresh, `Alt+D` price check (reserved). Conflicts are detected and reported.
- Click-through mode (`setIgnoreMouseEvents(..., { forward: true })`) with `Esc` as escape.
- Settings persistence in `%APPDATA%\Sarn\settings.json` — sanitised, atomically written,
  materialised on first launch.
- Manual-only `Client.txt` tail read (96 KB), zone detection per game:
  `You have entered X` for PoE 1, `[SCENE] Set Source [X]` for PoE 2.
- Campaign JSON loading: userData override first, bundled fallback, broken override ignored.
- `data/poe1-campaign.json` (Act 1 zones + 2 placeholder quests), `data/poe2-campaign.json`
  (documented skeleton), `scripts/validate-data.mjs`.
- Smoke harness: `npm start -- --smoke` drives every view, captures PNGs, counts opaque pixels,
  fails on renderer errors.
- GPL-3.0 licence, README, architecture/data/ToS/roadmap docs.

**Verified**

- `npm run validate:data` → ok (2 files, 1 expected warning).
- `npm run smoke` → `SMOKE_OK`, 6 captures, 0 errors, 0 hotkey conflicts.
- Real PoE 1 log: `Lioneye's Watch` → Act 1 in the feed.
- Real PoE 2 log via profile switch: `The Manor Ramparts` from `[SCENE] Set Source`, empty-data
  card shown instead of a broken checklist.
