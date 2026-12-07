# Decisions

Newest first. Each entry: what, why, and what it costs.

## D-008 — Interactive on launch, not click-through

Default state is interactive so a first-time user can actually find the buttons; `Esc` is the
panic hatch back to click-through, and `Ctrl+Shift+Space` toggles.
**Cost:** the first click over the overlay area goes to the panel, not the game. Revisit in M1
with an "always start click-through" setting.

## D-007 — Default hotkeys

`Ctrl+Shift+Space` click-through, `Ctrl+Shift+H` show/hide, `Ctrl+Shift+R` refresh, `Alt+D` price.
`Ctrl+Shift+S` was already owned by another app on this machine (the conflict was detected at
runtime, which is exactly why the check exists). `F5` was rejected as a default because a global
`F5` hijacks refresh in every other application.

## D-006 — Everything writable lives in userData

`%APPDATA%\Sarn\settings.json`, `%APPDATA%\Sarn\data\` for downloaded campaign JSON.
**Why:** Program Files is read-only, and a packaged app runs from inside an asar. Writing "next
to the exe" would break on the first install.

## D-005 — Quest tracking from reward lines, not `/passives`

The log never contains `/passives` output. `You have received a Passive Skill Point.` is logged,
timestamped, and ordered — enough to align rewards with campaign order.
**Cost:** the mapping needs a canonical reward order per act in the campaign JSON (M2 work).

## D-004 — Per-game zone patterns

PoE 1 logs `You have entered X`, PoE 2 logs `[SCENE] Set Source [X]` and nothing else. One
pattern cannot serve both. `findLastZone(lines, game)` tries the profile's pattern first, then
the other one, and filters non-places.

## D-003 — Electron 45 downloads lazily

Major 45 dropped `postinstall`, so the binary arrives on first `require('electron')`. Tooling
must not assume `node_modules/electron/dist` exists after `npm install`.
Also: `ELECTRON_RUN_AS_NODE` must be unset in this environment or the app starts as Node.

## D-002 — Project lives in `C:\AI\Projects\Sarn`

Per the canonical router (`C:\AI\AI_Memory\ROOT_ROUTER.md`), standalone apps belong in
`C:\AI\Projects\`. Registered in `PROJECT_INDEX.md`.

## D-001 — Name: Sarn

Short, one syllable, no homophone, PoE-native (Act 3 city), no software collision found.
Alternatives rejected: ExileLens (taken, same niche), Oriath (taken, price checker), Sextant
(mishearing risk), Waypoint (generic), Loupe/Cairn (strong, but less PoE identity).
