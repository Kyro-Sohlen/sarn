# Project memory

Facts worth not rediscovering. Update in place; do not let this become a diary.

## Environment

- Windows, PowerShell. Node 26.13.0, npm 11.20.0, git 2.55.0.
- Electron **45.6.1** — note: this major no longer ships a `postinstall` step. `require('electron')`
  downloads the binary lazily on first run (`node node_modules/electron/install.js` forces it).
- `ELECTRON_RUN_AS_NODE=1` is set in this machine's shell environment. It makes `electron.exe`
  behave like plain Node and the app silently fails to open a window. **Always unset it** before
  launching: `$env:ELECTRON_RUN_AS_NODE = $null`.
- App userData: `C:\Users\Kyro\AppData\Roaming\Sarn\settings.json`.

## Installs on this machine (probed, verified)

- PoE 1 (Steam): `C:\Program Files (x86)\Steam\steamapps\common\Path of Exile\logs\Client.txt`
  — 13,373,573 bytes, 121,478 lines.
- PoE 2 (Steam): `C:\Program Files (x86)\Steam\steamapps\common\Path of Exile 2\logs\Client.txt`
  — 764,106 bytes, 6,977 lines.
- Standalone GGG client for PoE 1 also exists at
  `C:\Program Files (x86)\Grinding Gear Games\Path of Exile\logs\Client.txt`.

## Log facts (measured, not assumed)

- PoE 1 zone line: `: You have entered Lioneye's Watch.` — 4,210 occurrences in the PoE 1 log.
- PoE 2 zone line: none. **0** occurrences of `You have entered` in the whole PoE 2 log.
  Instead: `[SCENE] Set Source [Ogham Village]` (188 lines) and
  `[LOADING SCREEN] (…) Duration = …` (47 lines).
- PoE 2 `[SCENE]` noise to filter: `(null)`, `(unknown)`, `Act 1`, `Act 2`, `… Hideout`.
- `/passives` output is **not** written to the log. Passive rewards appear as
  `: You have received a Passive Skill Point.` / `… 2 Passive Skill Points.`
- PoE 1 also logs passive tree actions: `Successfully allocated passive skill id: life1116`,
  which is a possible future source for tree tracking (not used yet).

## Awakened PoE Trade reference (verified in its source, 2026-12-07)

- **No `POESESSID`**: `gh api search/code` returns 0 hits in `SnosMe/awakened-poe-trade`.
  Nobody pastes tokens there. My earlier claim to the contrary was wrong.
- Rate limiters: `RateLimiter(max, window)` seeded at **1 request / 5 s**, rebuilt from
  response headers by `adjustRateLimits`, drained through a queue (`waitMulti`).
- Cache: `CACHE_TTL = 300` seconds for search and fetch.
- Recipe = headers-driven windows + queue + 300 s cache + one search per item.

## Trade session

- Optional `POESESSID`, stored encrypted by `trade/session.js` → `%APPDATA%\Sarn\trade-session.bin`
  (DPAPI, mode 0600). Electron 45 deprecates the sync `safeStorage` calls; use
  `isAsyncEncryptionAvailable` / `encryptStringAsync` / `decryptStringAsync`.
- The cookie is attached only for host `www.pathofexile.com`, and only after an explicit save.
- With a session GGG reports `Ip,Account`; the limiter keeps a bucket per scope and waits on
  the stricter one. Not yet observed with a real token — first user confirms it.

## Trade search shape (learned 2026-12-07)

- Rares/magics: filter by **category** (`armour.quiver`, `weapon.bow`, `accessory.ring`),
  never by base type — base-typing a common item collapses thousands of listings to
  dozens. Mapping lives in `src/main/trade/categories.js` (ids from Awakened's map).
- Aggregatable mods use **pseudo** stats: `pseudo_total_life`, `pseudo_total_attack_speed`,
  `pseudo_total_elemental_resistance`, `pseudo_total_mana`, `pseudo_total_energy_shield`.
- Default search is **unfiltered** (category + rarity). Stat filters are opt-in; their
  threshold defaults to the affix band floor ("this tier and better"). Measured on the
  test quiver: 2,239 category → 1,302 with total life → 293 with life + attack speed;
  six stats at band floors = 0, so an all-stat default can never show a market.

## Clipboard formats

- Confirmed from a real sample: the affix label comes **before** the mod line(s), and one
  label covers every following line until the next label — hybrid affixes print two stat
  lines (life + ES, armour + ES).
  ```
  { Prefix Modifier "Monk's" (Tier: 4) — Life, Defences, Energy Shield }
  +8(8-10) to maximum Energy Shield
  +22(18-23) to maximum Life
  ```
- Ranges feed the slider tracks; tiers display as `T4`. Crafted mods show `(Rank: 3)`
  instead of `(Tier: n)` and get no badge.
- Two stat lines can resolve to the **same** trade stat id (life, energy shield). The API
  rejects duplicate ids, so the client keeps the stronger roll.
- Mods often omit the leading `+` ("37 to maximum Life"); resolution tries both variants.
- Non-tradeable items (e.g. Golem's Core) make GGG answer "Unknown item base type";
  mapped to `unsupported-base`.

- Unique labels carry no tier: `{ Unique Modifier — Life }` / `{ Implicit Modifier — Attribute }`.
  The label's kind decides the stat family (implicit vs explicit vs crafted), which
  matters: the same "+# to Strength" exists as both an implicit and an explicit stat.
- `— Unscalable Value` mods (e.g. "Enemies within 2.5 metres are Intimidated") exist as
  trade stats but must not be filtered as if they scaled.
- Flasks, currency and Viscera samples: flasks parse to zero mods (base-only price),
  currency is refused as `unsupported-kind`, Viscera hits GGG's unknown base type.

## Input synthesis

- `uiohook-napi` 1.5.5 loads in Electron 45 via its prebuilt N-API binary. It must be
  `start()`ed before `keyTap` works — a bare `keyToggle` without `start()` silently does
  nothing.
- `keyTap(UiohookKey.C, [UiohookKey.Ctrl])` is the working Ctrl+C. Verified with a focused
  textarea: clipboard changed from BEFORE-VALUE to the selected text.
- Stop the hook on `will-quit`, or stray Electron processes linger and block the next
  launch with "Unable to move the cache: Access is denied".

## Electron 45 traps (each cost real time)

- `clipboard.readText()` returns a **Promise**. Reading it synchronously yields
  `[object Promise]`, which parses as "not an item / empty". Always await it (helper:
  `readClipboardText()` in `ipc.js`).
- Global `fetch` in the main process stalled on JSON POSTs to pathofexile.com while
  GETs worked — and the identical request succeeds from a bare Electron app and from
  Node. The app now uses `net.request`; scripts use `node:https`.
- Never poll a window with `executeJavaScript` while that renderer is awaiting
  `ipcRenderer.invoke`. The reply can starve and the pending call looks like a hung
  request. The smoke harness waits a fixed interval instead.

## Repo

- **https://github.com/Kyro-Sohlen/sarn** — public, GPL-3.0, default branch `main`.
- Created 2026-12-07 with `gh repo create` (account `Kyro-Sohlen`, authenticated in `gh`).
- `version.json` at the root is the update manifest; `data/*.json` are fetched raw from
  `main`. Renaming the repo or the branch breaks every user's update path.
- Release: push a `v*` tag → `.github/workflows/release.yml` builds portable + NSIS on
  windows-latest and attaches them.

## Trade API (measured 2026-12-07, see `Documentation/TRADE-API.md`)

- League ids are not display names; current softcore league is `Covens`.
- Stats: 2.15 MB, 18,680 entries — cache in `%APPDATA%\Sarn\cache\trade-stats-poe1.json`.
- Search limit `5:10:60,15:60:300,30:300:1800,600:21600:3600`; fetch `12:4:10,…`
  (12 per 4 seconds — ever). A 429 came back with `Retry-After: 1800`.
- Rate limits are per IP and shared with the user's browser. Never probe in bursts.
- Weighted-stat search is rejected unauthenticated ("too complex"); app uses AND
  with a relaxation ladder.
- Query shape, constraints and observations live in `Documentation/TRADE-API.md`.

## Verified 2026-12-07 (night)

- **Status**: only `available` (Instant Buyout and In Person). `any` and online-only are
  not used; offline trading exists via Faustus.
- **Rarity**: no filter for rare/magic/normal — warrants have no trade rarity and a
  `normal` filter returns zero. Uniques keep `unique`.
- **Mercenary warrants**: club sections per skill group; supports print `(Tier: 3)` and
  map to `mercenary.support_*` (266 of them) / `mercenary.skill_*` (273).
- **Complexity**: GGG refuses very large stat sets ("too complex") around 6–8 filters;
  the client halves and retries, UI shows `reduced`.
- **Leagues**: `/data/leagues` returns 24 rows for 8 leagues (pc/xbox/sony); filter to pc
  and de-dupe.
- **Limiter**: history is shared with scripts via `%APPDATA%\Sarn\rate-limit.json`;
  long bans were caused by scripts starting with an empty budget.

## Product

- Name: **Sarn** (Welsh for causeway). Backronym for the About screen: Stats · Acts · Rates · Notes.
- Chosen over ExileLens (existing PoE 2 tool), Oriath (existing price checker), Sextant, Waypoint.
- Window 420×780, right-docked, remembers bounds. Interactive on start (not click-through).

## Working notes

- The smoke harness is the only real proof of UI work. `npm run smoke` + read `.smoke/*.png`.
- Screenshots in the repo come from that harness, so they always match the code.

## Verified 2026-12-08 (evening)

- **poe.ninja economy API**: `GET https://poe.ninja/poe1/api/economy/exchange/current/overview?league=…&type=…`;
  types include Currency, Fragment, Oil, Fossil, Resonator, Essence, Scarab, Tattoo, Omen,
  DivinationCard; lines carry `primaryValue` (chaos), `volumePrimaryValue`,
  `sparkline.totalChange`; `core.rates.divine` converts chaos to divine. Cache 15 min,
  descriptive UA required by their docs.
- **Bulk exchange** (`POST /api/trade/exchange/{league}`): body key is `exchange`, not
  `query`; `have` = what you pay, `want` = what you get; no working sort key; at most ten
  offers; limits `5:15:60, 10:90:300, 30:300:1800`.
- **Gems**: search by `type` (gem name) with `misc_filters.gem_level/quality/corrupted`;
  max-level gems use `min` only.
- **Maps**: `type_filters.category = map` + `map_filters.map_tier`/`map_blighted`; unique
  maps by name, fixed bases (Shaper Guardian) by type.
- **Windows window quirks**: Electron `moved` fires only on macOS (use `move`); a hidden
  always-on-top `focusable:false` window may not come back via `showInactive()`; `show()`
  activates and reveals the taskbar over a game; `setFocusable(false)` + `show()` displays
  without activation.
- **Icons**: 635 PNGs, 3.6 MB, downloaded 3 at a time; served via `sarn-icon://`.
