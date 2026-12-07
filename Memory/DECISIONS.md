# Decisions

Newest first. Each entry: what, why, and what it costs.

## D-013 — Public repo at `Kyro-Sohlen/sarn`

Required for the update channel (manifest + releases) and for GPL distribution. Created
with `gh repo create`, pushed `main`.
**Cost:** the account name is in every URL; renaming later breaks `version.json` links.

## D-012 — Clamp window positions to the nearest display

Stored coordinates are matched to the display nearest them, then clamped inside its work
area. Unplugging a monitor therefore brings windows back on screen instead of leaving them
at x=4000 where nothing can reach them.

## D-011 — Price popup closes on blur

The popup exists for one glance. Clicking back into the game dismisses it; `Esc` does the
same. Smoke runs disable the blur close so screenshots are deterministic.
**Cost:** you cannot keep it open while playing to read later — by design, use the lens.

## D-010 — Lens uses `focusable: false`

Clicking the lens must not pull keyboard focus out of Path of Exile, or the character stops
moving. `focusable: false` maps to `WS_EX_NOACTIVATE` on Windows: the click still lands, the
game keeps focus.
**Cost:** unverified with a physical click as of 0.3.0 (only programmatic clicks in smoke).
If it turns out clicks are swallowed, the fallback is `Ctrl+Shift+H`.

## D-009 — Three windows, not one that morphs

A single window that hides its chrome and jumps between "panel" and "popup" positions breaks
badly: you cannot keep the companion where you left it and also pop a price card at the
cursor. Separate windows make each position independent and each lifetime obvious.
**Cost:** three renderer entries (`index.html`, `price.html`, `icon.html`) and a shared
preload; slightly more IPC fan-out for state broadcasts.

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
