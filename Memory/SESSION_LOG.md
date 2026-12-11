# Session log

## 2026-12-11 — PoE2 Acts 1-4 guidance

- Added 4 acts, 75 zones of read-only PoE2 area guidance from the supplied
  pre-1.0 guide; permanent rewards and 1.0 verification caveats are explicit.
- Added a campaign-data regression test; Acts 5-6 remain pending.
- 94/94 matrix tests pass; 0.80.32 installed.

## 2026-12-11 — restored canonical location

- Moved the complete repo back to `C:\AI\Projects\Sarn`.
- The DSH GUI workspace is just a grouping; it will point at this path.
- 90/90 matrix tests pass; installed app and `%APPDATA%\Sarn` unchanged.

## 2026-12-11 — moved into the Deepseek workspace (reverted)

- Moved the complete repo to `C:\Deepseek general\projects\sarn`.
- `.git`, data, `.tools`, `node_modules` and build output moved intact; old path removed.
- 90/90 matrix tests pass from the new path; installed app and `%APPDATA%\Sarn` unchanged.

## 2026-12-08 (late) — stages and proofs

- Added explicit hand-in stages (Dialla, Yeena, Clarissa) so multi-area quests list every
  step in the area where it happens.
- Gated auto-complete: Belly of the Beast proves Kaom/Daresso/Eyes; act transitions prove
  act bosses. Auto ticks carry an "auto-detected" label and unticking sticks.
- Missed rows show "visited" when the character has physically been in that area; the log
  still cannot prove kills, so the rest stays manual.

## 2026-12-08 (late) — full campaign data

- Rebuilt the campaign from the Exile Companion route (per-zone steps + reward tags):
  158 zones, 87 objectives, 24 skill points, 6/3/3 trials, plus pantheons and quest items.
  Kaom's Stronghold now lists Kaom; the old "No tasks here" was a data gap.
- Mini panel trimmed to tasks only and anchored beside the lens; stale positions are
  re-synced from the logged area on load.
- Next-up skips optional objectives; optional rewards stay visible under Here/Missed.

## 2026-12-08 (night) — pinned task panel

- "always on" pins a mini task window: Companion collapses into it on click-away/S, refresh
  re-reads the log, expand/unpin return to the full panel. Position persisted, content
  fitted, live updates from the campaign service.
- Smoke covers the pinned panel (opens, renders, unpins).
- Recorded the policy reasoning: passive log display is fine; input automation is not.

## 2026-12-08 (late) — Companion dashboard

- Companion is the only checklist: character hero, Here now, Missed, Next up; act list and
  log-size noise gone; S always opens it.
- Act resolution now replays log sequence (repeated zone names stay in the current act);
  level bands only break ties when there is no sequence.
- "Mark earlier objectives done" button for mid-campaign installs; earlier acts are never
  a to-do list.
- Class parsed from level lines; old stores migrated (class split, impossible positions
  repaired); Act 1 data order fixed.

## 2026-12-08 (night) — campaign tracking (M2 start)

- Client.txt watcher with truncation/rotation handling and partial-line buffering; a
  deleted log re-primes instead of corrupting progress.
- Characters learned from level-up lines, per-character stores, manual add/switch/delete.
- Act disambiguation for repeated zone names (level + forward-only cursor).
- Campaign dataset v1 (10 acts, 45 objectives: 24 skill points, 6/3/3 trials, 3 labs) and
  the Campaign rail view with Here now / Forgotten / Acts.
- Audit script covers log parsing, character switching, repeated zones, forgotten logic
  and watcher truncation; smoke captures the Campaign tab.

## 2026-12-08 (late) — unique jewels

- Unidentified uniques cannot be searched by name: type + unique rarity + `identified:
  false` finds 135 Timeless Jewels. Unknown-name errors are surfaced instead of 0.
- Timeless Jewel seeds ("Denoted service of 4195 … Balbala") resolve to
  `explicit.pseudo_timeless_jewel_balbala` and are sent as exact values (8 listings).
- Watcher's Eye aura mods resolve; name+base search returns the market.
- The popup got a 420 px floor and no longer twitches; signed rolls (exposure) fixed
  earlier in the evening.

## 2026-12-08 (evening) — currency, gems, maps, lens behaviour

- **Currency** now priced from poe.ninja's trade-weighted average (oils, fossils,
  essences, catalysts, cards), with live bulk offers as fallback. The bulk popup shows the
  price in the item card and the rest of the category ("Other oils") with icons, coins and
  coloured trends.
- **Gems** and **maps** became first-class: exact gem level/quality/corruption; map
  category + tier + blight flags. Unsupported kinds (unknown currency, some cards) refuse
  with zero requests.
- **Icons** are downloaded locally and served via a custom protocol (635 files, 3.6 MB).
- **Lens** is permanent: drag anywhere (position now saved — Windows only emits `move`,
  not `moved`), opacity slider, circular window shape, no rectangle.
- **Focus discipline**: the panel opens inactive (`showInactive`, focusable-off fallback)
  and closes on a click in the game; S re-presents an unfocused panel; Escape closes.
- Fixed a crash where `ICON_SIZE` was not imported, and the intermittent `exit 134` by
  buffering icon responses and quitting gracefully.
- **Signed rolls**: negative affixes ("extra -5(-6--4)%", sign vs "+#%" stat text, bounds
  clamped to 0, exposure/minion lines polluting the resistance pseudo) now parse, resolve
  and search correctly. All three viscera shapes verified live.
- **Viscera** fixed: they print a slot ("Upper Limb") instead of a base type, so the old
  `Viscera → viscera.body` mapping put arms in the body category (0 results). Slot
  categories + stripped trade type now return 1,772 listings for the Lesser Pocked Arm.
- **Default ticks now follow the base**: weapon/caster/armour/shield/quiver/jewellery/
  jewel/cluster/flask rulesets (D-031), verified on the real Sharktooth quiver.
## 2026-12-07 (night) — price-check UX and mercenary warrants

**Explicit search replaced auto-search.** Every filter change used to spend a request;
ten ticks were ten searches and the fastest way into GGG's long bans. The popup now does
one general search on `Alt+D`, then nothing while the user fine-tunes; a `Search` button
(or Enter) sends the final selection. Rapid clicks also shared the limiter history with
scripts (D-022), which is what actually caused the 1 800 s bans during verification.

**Rarity is always Any.** A mercenary warrant has no trade rarity, so `rarity: normal`
returned zero while the site's `Any` returned hundreds. Deleted the rarity filter for
rare/magic/normal and the "retry without rarity" query with it (D-025).

**Mercenary warrants.** The clipboard prints one section per skill group and spells tiers
as `(Tier: 3)` — the colon made our line filter treat every support as metadata, so no
support ever appeared. Fixed by stripping the tier before the metadata check and grouping
by section. 6 skills + 13 supports parse from the real Stormhand sample.

**Query shape.** One `and` group, never extra AND/OR/NOT groups; audited. GGG's
"too complex" ceiling is handled by halving and retrying with a `reduced` chip (D-024).

**UI.** League dropdown (PC realm only, de-duplicated), Search centred under the stats,
auto-fit window height clamped to the work area, presence filters without value boxes,
min/max fields, currency icons from GGG's static data, listing details fixed (mods are
objects with `description`).

## 2026-12-07 (night, correction) — Awakened uses no token

**Corrected:** I claimed Awakened PoE Trade uses `POESESSID` for account limits. Its source
has zero occurrences. What it actually does: `RateLimiter(max, window)` seeded at 1/5 s and
rebuilt from headers, a queue, and a 300 s cache. Sarn now has the cache too; second check
of the same item is 58 ms with no request.

**Lesson recorded:** verify third-party implementation claims in their source before
turning them into design decisions. `gh api search/code` takes ten seconds.

## 2026-12-07 (late) — account-scoped limits

**Built:** optional POESESSID support with DPAPI-encrypted storage, scoped limiter buckets
(`Ip` and `Account`), Settings UI card, smoke round trip (save → "set" → remove).

**Verified:** encrypted file is 63 bytes with no plaintext token, decrypts back to the same
string, clears cleanly; the UI round trip passes inside the smoke run; 14/14 limiter tests
including account-scope cases.

**Open:** the authenticated header shape (`Ip,Account`) has not been observed here — no
token to test with, and asking for one is not acceptable. First real user confirms.

## 2026-12-07 (night) — rate limiter, and the first real price check

**Built:** `RateLimiter` + 11 unit tests, block persistence, fast-fail behaviour, transport
switch to `net.request`, version 0.3.1.

**Verified live, through the running app:** Tabula Rasa → 233 online, 10 fetched, item
card expanded with rolls. Screenshot: `Documentation/media/price-live.png`.

**Follow-up (same night):** realised the automatic ladder spent up to three searches per
hover, and the binding bucket is 30 per 300 s (≈6/min sustained). Price check is now one
search + one fetch; widening is an explicit button. Also measured why Awakened PoE Trade
appears to search more: account-scoped limits via `POESESSID`, and one search per item.

**Found (all cost real time):**

- Electron 45's `clipboard.readText()` returns a Promise. The app was parsing
  `[object Promise]` and reporting an empty clipboard — which looked like a network bug.
- Global `fetch` POSTs hung inside the app but worked from a bare Electron app and from
  Node. Switched to `net.request`; scripts keep `node:https`.
- The smoke harness's `executeJavaScript` polling starved the pending IPC reply, so a
  perfectly good request looked hung. Fixed-interval wait instead.
- Spacing-only rate limiting allowed 24 searches/min against a 15/min bucket; the new
  limiter enforces the real windows and persists 429 blocks.

## 2026-12-07 (evening) — repo, three windows, release plumbing

**Built:** public repo + push; lens / companion / price-popup window split; per-display
position memory for lens and panel; `version.json`, release workflow, electron-builder
config and `npm run dist`.

**Verified:**

- `npm start -- --smoke` → `SMOKE_OK`, captures for icon (56×56), feed, refreshed,
  click-through, settings, PoE 2, price popup (400×560), expanded listing.
- Lens renders as a brass ring with the S mark; popup renders the full price result
  including expanded mod deltas.
- Positions are written to `settings.json` on `moved`/`resized`.

**Found:**

- `summaryHtml` in the price view referenced `ctx` from outside its scope — the popup
  rendered nothing and the smoke harness caught it only after I made `click()` report the
  missing selector. Reading the file had not caught it.
- Price window had no `console-message` listener at first, so its renderer errors were
  invisible; every window now gets `watchRenderer`.
- `focusable: false` on the lens: programmatic clicks work, a physical click is still
  untested (KNOWN_ISSUES #15).

**Open:** in-app update checker, data download to userData, app icon, live price run once
the GGG cooldown clears.

## 2026-12-07 (later) — price checker, and a lesson about rate limits

**Built:** the PoE 1 price pipeline end to end — item parser, trade stat index with
cache, query builder, relaxation ladder, rate-aware HTTP client, results UI with
expandable item cards and roll deltas, filter chips, open-in-browser, plus
`scripts/probe-api.mjs`, `scripts/probe-query.mjs`, `scripts/price-test.mjs`.

**Verified live before the lockout:**

- Leagues endpoint: current softcore league id is `Covens`.
- Stats endpoint: 2,152,851 bytes, 18,680 entries, 14 groups.
- Search + fetch both work unauthenticated with a plain identifiable User-Agent.
- All six mods of the test item resolved to correct stat ids (exact after fixing
  the normaliser, which had been eating the `+` sign).
- Query accepted by the API; totals measured across filter variations.

**Verified offline:**

- Results UI rendered from a captured API response: summary, filter chips,
  expandable listings with deltas, 420×780, zero renderer errors.

**Found:**

- Fetch limit is 12 per 4 s, search 5 per 10 s / 15 per 60 s / 30 per 300 s.
- Breaking the search limit gives `429` with `Retry-After: 1800`. **This happened**
  — ~30 development requests in five minutes tripped it. The app was not running;
  my probing was. Consequences: no more probing in bursts, and the app's rate
  gate now waits on `x-rate-limit-ip-state` instead of only spacing requests.
- Weighted-stat search is unavailable unauthenticated: `Invalid stat weight type`
  / `Query is too complex`. The design uses AND + a relaxation ladder instead.
- A 6-mod AND at a 10% margin returns 0 for a near-perfect rare; dropping one mod
  returns results. Hence the ladder.
- Filtering `corrupted: true` cuts a base market from 132 to 4 — not filtered.

**Open:** live end-to-end price check in the running app (blocked on the 1800 s
cooldown), league picker in Settings, gems/currency.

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
## 2026-12-08 (evening) — currency, gems, maps, lens behaviour

- **Currency** now priced from poe.ninja's trade-weighted average (oils, fossils,
  essences, catalysts, cards), with live bulk offers as fallback. The bulk popup shows the
  price in the item card and the rest of the category ("Other oils") with icons, coins and
  coloured trends.
- **Gems** and **maps** became first-class: exact gem level/quality/corruption; map
  category + tier + blight flags. Unsupported kinds (unknown currency, some cards) refuse
  with zero requests.
- **Icons** are downloaded locally and served via a custom protocol (635 files, 3.6 MB).
- **Lens** is permanent: drag anywhere (position now saved — Windows only emits `move`,
  not `moved`), opacity slider, circular window shape, no rectangle.
- **Focus discipline**: the panel opens inactive (`showInactive`, focusable-off fallback)
  and closes on a click in the game; S re-presents an unfocused panel; Escape closes.
- Fixed a crash where `ICON_SIZE` was not imported, and the intermittent `exit 134` by
  buffering icon responses and quitting gracefully.
- **Signed rolls**: negative affixes ("extra -5(-6--4)%", sign vs "+#%" stat text, bounds
  clamped to 0, exposure/minion lines polluting the resistance pseudo) now parse, resolve
  and search correctly. All three viscera shapes verified live.
- **Viscera** fixed: they print a slot ("Upper Limb") instead of a base type, so the old
  `Viscera → viscera.body` mapping put arms in the body category (0 results). Slot
  categories + stripped trade type now return 1,772 listings for the Lesser Pocked Arm.
- **Default ticks now follow the base**: weapon/caster/armour/shield/quiver/jewellery/
  jewel/cluster/flask rulesets (D-031), verified on the real Sharktooth quiver.
## 2026-12-07 (night) — price-check UX and mercenary warrants

**Explicit search replaced auto-search.** Every filter change used to spend a request;
ten ticks were ten searches and the fastest way into GGG's long bans. The popup now does
one general search on `Alt+D`, then nothing while the user fine-tunes; a `Search` button
(or Enter) sends the final selection. Rapid clicks also shared the limiter history with
scripts (D-022), which is what actually caused the 1 800 s bans during verification.

**Rarity is always Any.** A mercenary warrant has no trade rarity, so `rarity: normal`
returned zero while the site's `Any` returned hundreds. Deleted the rarity filter for
rare/magic/normal and the "retry without rarity" query with it (D-025).

**Mercenary warrants.** The clipboard prints one section per skill group and spells tiers
as `(Tier: 3)` — the colon made our line filter treat every support as metadata, so no
support ever appeared. Fixed by stripping the tier before the metadata check and grouping
by section. 6 skills + 13 supports parse from the real Stormhand sample.

**Query shape.** One `and` group, never extra AND/OR/NOT groups; audited. GGG's
"too complex" ceiling is handled by halving and retrying with a `reduced` chip (D-024).

**UI.** League dropdown (PC realm only, de-duplicated), Search centred under the stats,
auto-fit window height clamped to the work area, presence filters without value boxes,
min/max fields, currency icons from GGG's static data, listing details fixed (mods are
objects with `description`).

## 2026-12-07 (night, correction) — Awakened uses no token

**Corrected:** I claimed Awakened PoE Trade uses `POESESSID` for account limits. Its source
has zero occurrences. What it actually does: `RateLimiter(max, window)` seeded at 1/5 s and
rebuilt from headers, a queue, and a 300 s cache. Sarn now has the cache too; second check
of the same item is 58 ms with no request.

**Lesson recorded:** verify third-party implementation claims in their source before
turning them into design decisions. `gh api search/code` takes ten seconds.

## 2026-12-07 (late) — account-scoped limits

**Built:** optional POESESSID support with DPAPI-encrypted storage, scoped limiter buckets
(`Ip` and `Account`), Settings UI card, smoke round trip (save → "set" → remove).

**Verified:** encrypted file is 63 bytes with no plaintext token, decrypts back to the same
string, clears cleanly; the UI round trip passes inside the smoke run; 14/14 limiter tests
including account-scope cases.

**Open:** the authenticated header shape (`Ip,Account`) has not been observed here — no
token to test with, and asking for one is not acceptable. First real user confirms.

## 2026-12-07 (night) — rate limiter, and the first real price check

**Built:** `RateLimiter` + 11 unit tests, block persistence, fast-fail behaviour, transport
switch to `net.request`, version 0.3.1.

**Verified live, through the running app:** Tabula Rasa → 233 online, 10 fetched, item
card expanded with rolls. Screenshot: `Documentation/media/price-live.png`.

**Follow-up (same night):** realised the automatic ladder spent up to three searches per
hover, and the binding bucket is 30 per 300 s (≈6/min sustained). Price check is now one
search + one fetch; widening is an explicit button. Also measured why Awakened PoE Trade
appears to search more: account-scoped limits via `POESESSID`, and one search per item.

**Found (all cost real time):**

- Electron 45's `clipboard.readText()` returns a Promise. The app was parsing
  `[object Promise]` and reporting an empty clipboard — which looked like a network bug.
- Global `fetch` POSTs hung inside the app but worked from a bare Electron app and from
  Node. Switched to `net.request`; scripts keep `node:https`.
- The smoke harness's `executeJavaScript` polling starved the pending IPC reply, so a
  perfectly good request looked hung. Fixed-interval wait instead.
- Spacing-only rate limiting allowed 24 searches/min against a 15/min bucket; the new
  limiter enforces the real windows and persists 429 blocks.

## 2026-12-07 (evening) — repo, three windows, release plumbing

**Built:** public repo + push; lens / companion / price-popup window split; per-display
position memory for lens and panel; `version.json`, release workflow, electron-builder
config and `npm run dist`.

**Verified:**

- `npm start -- --smoke` → `SMOKE_OK`, captures for icon (56×56), feed, refreshed,
  click-through, settings, PoE 2, price popup (400×560), expanded listing.
- Lens renders as a brass ring with the S mark; popup renders the full price result
  including expanded mod deltas.
- Positions are written to `settings.json` on `moved`/`resized`.

**Found:**

- `summaryHtml` in the price view referenced `ctx` from outside its scope — the popup
  rendered nothing and the smoke harness caught it only after I made `click()` report the
  missing selector. Reading the file had not caught it.
- Price window had no `console-message` listener at first, so its renderer errors were
  invisible; every window now gets `watchRenderer`.
- `focusable: false` on the lens: programmatic clicks work, a physical click is still
  untested (KNOWN_ISSUES #15).

**Open:** in-app update checker, data download to userData, app icon, live price run once
the GGG cooldown clears.

## 2026-12-07 (later) — price checker, and a lesson about rate limits

**Built:** the PoE 1 price pipeline end to end — item parser, trade stat index with
cache, query builder, relaxation ladder, rate-aware HTTP client, results UI with
expandable item cards and roll deltas, filter chips, open-in-browser, plus
`scripts/probe-api.mjs`, `scripts/probe-query.mjs`, `scripts/price-test.mjs`.

**Verified live before the lockout:**

- Leagues endpoint: current softcore league id is `Covens`.
- Stats endpoint: 2,152,851 bytes, 18,680 entries, 14 groups.
- Search + fetch both work unauthenticated with a plain identifiable User-Agent.
- All six mods of the test item resolved to correct stat ids (exact after fixing
  the normaliser, which had been eating the `+` sign).
- Query accepted by the API; totals measured across filter variations.

**Verified offline:**

- Results UI rendered from a captured API response: summary, filter chips,
  expandable listings with deltas, 420×780, zero renderer errors.

**Found:**

- Fetch limit is 12 per 4 s, search 5 per 10 s / 15 per 60 s / 30 per 300 s.
- Breaking the search limit gives `429` with `Retry-After: 1800`. **This happened**
  — ~30 development requests in five minutes tripped it. The app was not running;
  my probing was. Consequences: no more probing in bursts, and the app's rate
  gate now waits on `x-rate-limit-ip-state` instead of only spacing requests.
- Weighted-stat search is unavailable unauthenticated: `Invalid stat weight type`
  / `Query is too complex`. The design uses AND + a relaxation ladder instead.
- A 6-mod AND at a 10% margin returns 0 for a near-perfect rare; dropping one mod
  returns results. Hence the ladder.
- Filtering `corrupted: true` cuts a base market from 132 to 4 — not filtered.

**Open:** live end-to-end price check in the running app (blocked on the 1800 s
cooldown), league picker in Settings, gems/currency.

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
