# Known issues

## Campaign

- Objectives are ticked by hand: Client.txt does not log quest/trial completion.
- Character identity needs a level-up line; a brand-new log or a returning character can
  be added manually from the Companion ("＋").
- PoE 2 has no watcher patterns beyond `[SCENE] Set Source` and its campaign data is still
  the skeleton.
- A log cleared before Sarn's first run leaves no sequence; the level band then picks the
  act, and the catch-up button is the escape hatch.
- The campaign dataset is marked `verified: false` (facts sourced from the wiki/guide,
  but not yet checked zone-by-zone in game).

Status: open / watching / fixed. Keep the list short and honest.

| # | Issue | Status | Notes |
| --- | --- | --- | --- |
| 1 | Native acrylic unverified | watching | `backgroundMaterial: 'acrylic'` is wired behind a setting but never visually confirmed on this machine. Toggle it in Settings, restart, compare. If it blanks the window, the try/catch already falls back to plain construction |
| 2 | No overlay over exclusive fullscreen | by design | Nothing external can draw above exclusive fullscreen. Windowed Fullscreen is required; the README says so |
| 3 | PoE 2 campaign data is empty | open | Deliberate. M4 fills it; the file says so and the validator warns |
| 4 | Hotkeys are display-only | open | Whole keys can be registered from settings.json, but there is no capture UI yet (M2) |
| 5 | About card overflows the viewport | open | Cosmetic; the view scrolls. Tighten once real settings rows exist |
| 6 | No icon / no code signing | open | M5. Unsigned builds will trigger SmartScreen |
| 7 | Mercenary supports de-duplicated | by design | The same support under two skills appears once; our query is one flat AND group, so a second row would change nothing and risk the complexity cap |
| 8 | "Too complex" degradation | watching | GGG refused queries around 6–8 filters. The client halves and retries, showing a `reduced` chip; the threshold may shift with GGG's backend |
| 9 | Long rate-limit bans from probing | fixed | Scripts used to start with an empty limiter history. They now share `%APPDATA%\Sarn\rate-limit.json` (D-022) |
| 10 | League list realms | fixed | `/data/leagues` returns pc/xbox/sony duplicates; filtered to PC and de-duplicated |
| 11 | Lens disappears after one click | fixed | Hiding then restoring an always-on-top `focusable:false` window is unreliable on Windows; the lens is never hidden now (D-030) |
| 12 | Panel goes behind the game / first click seems to close it | fixed | Companion now `screen-saver` topmost, re-asserts on focus, and S re-presents an unfocused panel |
| 13 | Opening the panel reveals the taskbar (alt-tab effect) | fixed | `show()` activated the window; `showInactive()` + focusable-off fallback keeps the game focused |
| 14 | Rectangle halo around the lens | fixed | Outer box-shadow clipped by the 56x56 window; inset-only shadows + circular window shape |
| 15 | Smoke aborted with exit 134 after success | fixed | `app.exit()` skipped `before-quit`; buffered icon responses and `app.quit()` with fallback |
| 16 | Windows `showInactive` resurrection | watching | Underlying Electron/Windows quirk behind #11/#12; `presentCompanion()` has a focusable-off fallback |
| 7 | PoE 2 zone can be a hideout name | watching | `[SCENE]` values include things like `Plateau of the Gods Hideout`; filtered by the `Hideout` suffix rule |
| 8 | Path field shows the tail of long paths | open | `direction: rtl` truncation. Reads oddly but keeps the filename visible; tooltip has the full path |
| 9 | Settings file is written on first launch | fixed | Defaults are materialised so the file is inspectable (`settings.js` `load`) |
| 10 | Smoke run inherited last view from the previous run | fixed | The harness now clicks the feed rail first; it started as an accidental test of last-view persistence |
| 11 | Live price check in the app not yet verified | open | Pipeline verified live and UI verified offline; the final app→API→cards run is blocked on GGG's 1800 s lockout. Retry after it clears |
| 12 | Development probing tripped a 30-minute search lockout | watching | Rate limits are per IP and shared with the user's browser. Never burst-test against the live API; use the `test/fixtures` path |
| 13 | Gems, currency, maps not priced | open | Parser recognises them and the pipeline refuses them as `unsupported-kind` |
| 14 | Corrupted items are not filtered | by design | Filtering it hid 128 of 132 listings; listings carry a badge instead |
| 15 | Lens click never tested with a physical mouse | open | `focusable: false` windows should still receive clicks, but smoke only clicks programmatically. First real-world check: click the lens once. Fallback is `Ctrl+Shift+H` |
| 16 | Lens drag handle is only the 5 px rim | open | The centre is the button, so there is no other draggable area. Widen the rim if it feels fiddly |
| 17 | Release workflow untested on GitHub Actions | open | Built locally with `npm run dist`; the `v*` tag path has not run once |
| 18 | No application icon for the exe/installer | open | Window and lens have art; `build/icon.ico` does not exist yet |
| 19 | Never build while npm is writing | watching | A background `npm install` rewrote `package.json` mid-pack; the asar shipped a corrupt `package.json` that only failed at launch. `npm run dist` must not overlap dependency changes |
| 20 | Packaged smoke writes screenshots to `%TEMP%\sarn-smoke` | by design | The asar is read-only; `SMOKE_DIR` falls back to temp when the app dir is not writable |
| 21 | Electron 45 clipboard is async | fixed | `readText()` returns a Promise; `readClipboardText()` awaits either shape |
| 22 | `executeJavaScript` polling can starve a pending IPC invoke | fixed | Smoke harness no longer polls while price-check is in flight |
| 23 | Global fetch POST stalls inside the app | fixed | Transport switched to `net.request`; see D-015 |
| 24 | Packaged build with a native module untested | fixed | `npmRebuild: false` + `asarUnpack: **/*.node`; packaged smoke reports `inputAvailable: true` |
| 25 | Sign-less clipboard mods fell through to fuzzy | fixed | "37 to maximum Life" now matches "+# to maximum Life" exactly |
