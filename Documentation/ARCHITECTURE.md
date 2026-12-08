# Architecture

## Pinned task panel

`src/main/window.js#createTasksWindow` is a fourth window: small, frameless, always on
top, position persisted in `settings.tasks`. `src/renderer/tasks.html` + `js/tasks.js`
render the live campaign state pushed over `sarn:campaign:changed`. Pinned mode is stored
in `settings.companion.tasksPinned`; while on, hiding the Companion shows the mini instead,
and the lens toggles between the two.

## Campaign data sources

- Wiki MediaWiki API (parse): `scripts/fetch-wiki-rewards.mjs` produces
  `data/poe1-wiki-rewards.json` (23 skill quests = 24 points, 10 respec quests = 20).
  The wiki Cargo API currently returns MWException, so rendered wikitext is parsed.
- Exile Companion walkthrough → `data/poe1-act-steps.json` → `data/poe1-campaign.json`.
- Client.txt `/passives` output is logged and is the authoritative per-character list of
  claimed skill-point quests; the tracker parses it exactly.

## Campaign tracking

- `src/main/log/tail.js` — one-off tail reader for the health-check button.
- `src/main/game/log-watcher.js` — incremental watcher (prime, append, truncation,
  partial lines).
- `src/main/game/campaign-tracker.js` — parses area/level lines, resolves repeated zone
  names by level + act cursor, keeps per-character progress in
  `%APPDATA%/Sarn/campaign-progress.json`.
- `src/main/game/service.js` — owns both, restarts when the game profile or log path
  changes, exposes state/actions to IPC.
- `data/poe1-campaign.json` — acts → zones → objectives (skill / trial / lab / respec /
  pantheon / quest), 158 zones and 87 objectives, overridable from the userData `data`
  directory. Source steps live in `data/poe1-act-steps.json`; rebuild with
  `node scripts/build-campaign-data.mjs`.
- `src/renderer/js/views/feed.js` — the Companion dashboard: character hero, Here now,
  Missed, Next up.

IPC: `sarn:campaign:*` (state, character, create, delete, toggle, refresh) plus the
`sarn:campaign:changed` push.

## Process split

```
┌──────────────────────────── main (Node) ────────────────────────────┐
│ main.js      lifecycle · hotkeys · click-through · smoke harness     │
│ window.js    BrowserWindow construction · bounds persistence         │
│ settings.js  defaults · sanitisation · atomic write                  │
│ ipc.js       the only renderer-facing surface                        │
│ log/tail.js  tail reader · per-game zone detection                   │
│ data/…       campaign JSON (userData override → bundled fallback)    │
└───────────────▲──────────────────────────────────────────────────────┘
                │ contextBridge allowlist (no node, no fs, no fetch)
┌───────────────┴──────────────── renderer (Chromium) ────────────────┐
│ app.js       state, routing, actions                                 │
│ views/*.js   render(ctx) → HTML string, bind(panel, ctx) → listeners │
│ styles/*     tokens · base · components · views                      │
└──────────────────────────────────────────────────────────────────────┘
```

The renderer cannot touch the filesystem or the network. It can call twelve named IPC handlers
and nothing else. The preload is 40 lines and exposes `window.sarn`.

## Window model

Three windows, each with one job:

| Window | Created | Shown | Focus | Position |
| --- | --- | --- | --- | --- |
| `icon` | at boot | always | `focusable: false` — never steals focus from the game | `settings.icon`, dragged by the 5px rim |
| `companion` | at boot, hidden | lens click / `Ctrl+Shift+H` | focused when opened (you need to type) | `settings.window`, clamped to its display |
| `price` | lazily on first `Alt+D` | price hotkey | `showInactive`, focused on click | at the cursor, flipped to stay on screen |

- All three are `frame: false`, `transparent: true`, `alwaysOnTop` at level `screen-saver`,
  `skipTaskbar`.
- The lens uses `focusable: false` (Windows `WS_EX_NOACTIVATE`) so a click does not pull
  keyboard focus out of Path of Exile. Its drag handle is the 5 px rim; the centre is the
  button, marked `-webkit-app-region: no-drag`.
- The price popup closes on `blur` (clicking into the game dismisses it) and on `Esc`.
  Smoke runs suppress the blur close so screenshots stay deterministic.
- Companion click-through is `setIgnoreMouseEvents(true, { forward: true })`; the lens and
  popup are always interactive.
- Positions are clamped to the work area of the display nearest the stored coordinates, so
  a window saved on a disconnected monitor comes back on screen instead of off it.

## The glass

Chromium's `backdrop-filter` cannot sample the game's pixels; on a transparent window it has
nothing to blur. The look is therefore constructed: two off-centre light pools, a vertical
gradient, a 1px top highlight, a deep outer shadow. Native DWM acrylic is available behind the
`appearance.nativeAcrylic` setting but is off by default and unverified on this machine.

## State flow

Single source of truth is `settings.json` in main. The renderer holds a copy of the last
snapshot. Mutations go renderer → IPC → settings → broadcast → renderer.

Deliberately asymmetric: `onState` re-renders the active view **only** when the game profile
changed, so typing in the notes field is not interrupted by unrelated updates.

## Security posture

- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`.
- CSP: `default-src 'none'` with only self-hosted script/style/image.
- `setWindowOpenHandler` denies all popups; `will-navigate` is blocked.
- `openExternal` accepts `https://` only.
- Settings patches are whitelisted per key and per section before persistence.

## Verification

`npm run smoke` boots the real binary with `--smoke`, waits for the renderer, drives the rail
and the Refresh button through `executeJavaScript`, captures each view with `capturePage()`,
counts opaque pixels (blank-window guard), collects any renderer error, and exits 1 on failure.
Output: `.smoke/sarn-*.png`.

## Price-check scheduling

Three layers keep request use in proportion to deliberate actions:

1. **Renderer state first.** Ticking a stat, dragging a slider or changing base/corrupted
   updates `ctx` and re-renders immediately; it never sends a request. The `Search`
   button (or `Enter`) is the only thing that asks the main process for a price.
2. **Budget gate.** Before sending, the renderer asks `sarn:trade:cooldown`. Short waits
   are waited out with a status line; a block longer than 6 s is not waited on at all —
   the main process answers with the rate-limited preview (parsed item + filters) and no
   request is made.
3. **Main-process limiter** (see TRADE-API.md) remains the hard ceiling, backed by a
   persisted history shared with any script using the same HTTP module.

The popup opens with one general search using the default important stats, so there is
always something on screen while the user decides what to tick.

## Window sizing

The price popup is not a fixed size. After every render the renderer measures `header +
pinned item card + scroll content + footer` and calls `sarn:price:fit`; the main process
clamps the height to the work area under the cursor (`display height − 56 px`, minimum
320 px) and nudges the window up if growing would push the bottom off-screen. Measuring
is skipped while the loading card is visible and debounced by 80 ms so a burst of renders
costs one resize.

Inside the window, the item card lives in a pinned `.price-fixed` block and everything
below it (stat filters, listings, other-currency prices) scrolls in `.price-scroll`.

## Mercenary warrants

Warrants are not affix items. The clipboard prints one section per skill group:

```
--------
Conductivity
Greater More Duration (Tier: 3)
--------
```

`mercenaryMods()` mines those lines against GGG's `mercenary` stat group
(`mercenary.skill_*`, `mercenary.support_*`), strips the game's `(Tier: 3)` spelling,
matches it to the trade site's `(Tier 3)`, and assigns each support to the skill of its
section. They become presence filters: ticked means "must have", no value to set.

## Item icons are local

GGG's static data grants every currency, fragment, card and oil a small PNG. Sarn
downloads them once into `%APPDATA%\Sarn\cache\icons\` and serves them through a
privileged `sarn-icon://` protocol that only exposes that directory. The renderer's CSP
allows the scheme; a missing icon falls back to the CDN URL and is queued for download,
so the first popup after a fresh install still paints. Entries refresh monthly, the
whole catalogue (635 ids) warms in the background after the static data loads, and the
manifest is flushed on exit even if the debounce has not fired.

## Lens lifetime and focus

The lens is the only permanent surface and is **never hidden**. Hiding it and restoring it
later meant relying on `showInactive()` resurrecting an always-on-top, `focusable: false`
window, which is unreliable on Windows; losing it left the app with no way back.

The companion is shown with `showInactive()` so it does not activate — activating a window
over a borderless-fullscreen game makes Windows drop the game and reveal the taskbar.
`presentCompanion()` falls back to `setFocusable(false)` → `show()` → `setFocusable(true)`
when `showInactive()` does not bring a hidden window back; a window that cannot be focused
cannot steal the foreground. The panel is `screen-saver` topmost and re-asserts that on
focus. Because neither overlay ever receives a blur, dismissal runs through one global
mouse-down hook: clicks outside the price popup or companion close them (the companion has
a setting to require S/Esc/Hide instead), and clicks on the lens are excluded so its toggle
owns them.

## Currency prices

Bulk items do not use stat filters. The price comes from poe.ninja's documented economy
overview first (`primaryValue`, hourly volume, seven-day change), which is a trade-weighted
average rather than one bait listing; live bulk-exchange offers are the fallback. The item
card carries the checked item's price and trend, the card below lists the rest of its
category with icons. Icons are local (`sarn-icon://`), see *Item icons are local*.

## Known constraints

- Exclusive fullscreen cannot be overlaid by any external app. Windowed Fullscreen required.
- Transparent windows occasionally skip `ready-to-show`; a 1.5 s fallback shows the window.
- Global hotkeys are system-wide by nature; a combo already owned by another app is reported in
  Settings rather than silently dropped.


## Third-party policy note

GGG's third-party policy forbids automating gameplay, modifying the client, or reading
game memory. Sarn only tails the client's own log file, reads the clipboard when the user
presses the price-check hotkey, and displays information. Area-driven updates are display
updates, not actions. See https://www.pathofexile.com/developer/docs#third-party.
