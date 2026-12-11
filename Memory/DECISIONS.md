# Decisions

Newest first. Each entry: what, why, and what it costs.

## D-046 — PoE2 campaign Acts 1-4 are unverified guidance

The only available Act 1-4 source is a pre-1.0 / 0.5.5-era area guide. It was
adapted into 75 zones with read-only guide steps and permanent-reward notes.
`verified` stays false and the data says to check against the live 1.0 game.
Acts 5-6 are deliberately absent; no layout, zone or reward data is invented.
The UI does not infer completion from these guides.

## D-045 — Back to the canonical C:\AI\Projects location

The DSH GUI "workspace" is only a navigation grouping; it does not require moving the
repository. Sarn is back at `C:\AI\Projects\Sarn`, where the canonical C:\AI rules put
standalone apps. 90/90 tests pass after the move back, and the GUI workspace now points
at that path.

## D-044 — Project moved into the Deepseek workspace (reverted by D-045)

Sarn now lives at `C:\Deepseek general\projects\sarn`. The repository, `.git`, databases,
tools and build output moved together; the old `C:\AI\Projects\Sarn` path is gone. The
installed app and `%APPDATA%\Sarn` are untouched, and 90/90 tests pass from the new path.
The workspace index points at `projects/sarn/`; release commands now run from there.

## D-043 — /passives beats inference for skill points

The game writes the /passives summary into Client.txt, naming every claimed skill-point
quest. That is exact, so it is parsed and applied directly; the earlier "next skill quest
in this act" heuristic remains only as a fallback for clients/logs where the command was
never run. Zone and NPC dialogue remain localized, so trigger data stays English-first.

## D-042 — Dialogue is evidence only when the line is a completion line

Client.txt logs NPC speech, including unique quest-completion quotes. Those lines are used
as triggers; boss intro/combat taunts are not, because they occur before the outcome. The
wiki walkthrough supplies the completion quote per quest, so triggers are generated rather
than hand-guessed. Lines the game does not print (or the player skipped) simply leave the
manual tick in place.

## D-041 — Only gated progression is auto-ticked

Client.txt records where you went, not what you killed. So auto-completion is limited to
steps a later area proves by construction: entering the Belly means both Eyes were used,
entering the next act means the act boss died. Everything else stays a manual tick, with a
"visited" marker to show the app knows you were there. This avoids silently marking skipped
bosses as done.

## D-040 — Campaign data comes from a route source, not hand-curated lists

The v1 checklist only knew permanent rewards, so ordinary story zones showed "No tasks
here" (Kaom's Stronghold being the report). v2 parses the Exile Companion walkthrough into
zone → steps → reward tags and canonicalises zone names against the wiki's act lists. This
covers every act route, keeps 24/12/3 validation, and can be regenerated instead of
hand-edited. Cost: optional route steps are filtered by heuristics, so a few flavour
signposts are intentionally absent.

## D-039 — Area changes drive display, never input

Reading Client.txt and re-rendering on "You have entered …" is passive: no game memory,
no client modification, no synthetic input. Input is only used for the user's own
price-check hotkey (clipboard copy), same as Awakened PoE Trade. That is why the pinned
panel can follow the area automatically: it is a display update, not gameplay automation.
Anything that plays the game for the user (auto-flask, auto-click, auto-trade) would be
against GGG's third-party policy and is out of scope.

## Pinned mini panel

When "always on" is active the Companion collapses into a small always-on-top task panel
on click-away/S. This trades some screen space for a permanent reminder; the panel can be
unpinned at any time and its position is remembered.

## D-038 — Sequence beats level; catch-up covers late starts

Act detection replays the log's zone sequence and only lets a level band pick between
same-named zones when there is no sequence at all. Completion assumptions are not inferred
from level: instead, a "Mark earlier objectives done" button lets a player who installs
Sarn mid-campaign (or on maps) declare the past done once. "Missed" is scoped to earlier
areas of the current act, so the Companion never turns into a list of old acts.

## D-037 — Campaign tracking is log-only, per character, manual ticks

Client.txt gives area entries and your level-ups, no objective confirmations. So the
tracker never claims an objective is done by itself; it shows what is *here* and what was
*forgotten*, and the player ticks. Character identity comes from level-up lines (the only
reliable self-name signal in the log); deaths and party joins are ignored. Repeated zone
names are resolved by level and a forward-only act cursor, and the resolved act is stored
with each visit so forgotten lists cannot drift later.

## D-036 — Maps are rolls, not tiers

Maps previously sent category + tier only, so every rare map of a tier looked the same.
They now use the normal stat pipeline: mods are filters (up to four ticked by default),
tier/bonuses are `map_filters` floors, and a zero-result search retries once without the
bonus floors. Cost: a map with rare mod combinations can return very few listings, which
is honest — that is the market for that roll set.

## D-035 — Base-only is a first-class search

For bases whose type carries the value (Simplex Amulet, grown Wombgift items), a
stats-only search under-reports the market: with tight roll defaults the sample returned 0
while the base market held 3,326 listings. Normal items now default to exact base, grown
normals tick their explicit rolls, and a "base item" chip clears all rolled stats for one
search, keeping fractured ones by default (fractured mods cannot be rerolled — Awakened
shows them under its BASE ITEM tab for the same reason).

## D-034 — Wombgifts by type, Valdo maps by fixed base

Wombgifts look like currency to the parser (rarity: Currency) but are listed under the
`wombgift` category, so they get their own path instead of the currency/poe.ninja one.
Valdo maps are rare maps on a fixed base; their generated names are not searchable, so the
query sends the type only and shows the area/reward as information.

## D-033 — Unidentified uniques search by type, Timeless seeds are exact

An unidentified unique prints only its base type, so `name` is invalid — the query uses
type + unique rarity + `identified: false`. A Timeless Jewel's "Denoted service of #"
line is a GGG pseudo stat keyed by akhara; the seed determines the jewel's passives, so
the filter is sent as an exact value rather than a floor.

## D-032 — Viscera are searched by slot + stripped type

A viscera prints its slot ("Upper Limb") instead of a base type, and the trade type drops
the tier word. A single hard-coded `Viscera → viscera.body` mapping sent arms and legs to
the body category, where nothing matches. The parser now records the slot, the query uses
the slot category plus the stripped type, and the implicit roll is a default stat (it is
the item's only scalable line).

## D-031 — First search ticks stats by item class

A generic weight list treated a wand and a pair of boots the same, so the first search
could tick "+20 to maximum Mana" on a wand whose value is spell damage and cast speed.
Defaults now pick a ruleset from the base class (`weapon`, `casterWeapon`, `armour`,
`shield`, `quiver`, `jewellery`, `jewel`, `cluster`, `flask`) and score the resolved
stat families with roll quality. Damage over Time is part of those families
(`Damage over Time Multiplier` 0.9, `increased Damage over Time` 0.7) — it is
value-defining when present and harmless when absent.
**Cost:** a small rule table to maintain per class; unknown classes fall back to the old
generic weights.

## D-030 — The lens is permanent, the panel never steals focus

The lens is the only way back into Sarn, so hiding it was always a trap: restoring it
depended on `showInactive()` resurrecting an always-on-top, `focusable:false` window,
which fails on real Windows machines. The lens is now never hidden. The panel opens with
`showInactive()` (and a `setFocusable(false)` fallback) because activating a window over
a fullscreen-ish game makes Windows drop the game and reveal the taskbar.
**Cost:** the lens floats over the game at all times — by design; opacity is adjustable.

## D-029 — poe.ninja is the price truth for bulk items

A cheapest listing is often a single-unit bait offer; for currency-like items the
trade-weighted average from poe.ninja is what people actually mean by "worth". Sarn asks
their documented economy overview first, slices the category for the sibling list, and
falls back to live bulk-exchange offers only when ninja has no line.

## D-028 — Icons live in the app, not on the CDN

Every currency/fragment/card icon is downloaded once into `%APPDATA%\Sarn\cache\icons`
and served through a privileged `sarn-icon://` protocol restricted to that directory.
Monthly refresh, CDN URL while a download is in flight. The UI works offline and does not
depend on poecdn availability.

## D-027 — Overlays dismiss through one global mouse hook

Neither the price popup nor the companion takes focus, so they never receive a blur.
Both are dismissed by a global mouse-down watcher instead: clicks outside their bounds
(and outside the lens) close them. The companion has a setting to require S/Esc/Hide
instead.

## D-026 — Explicit Search instead of auto-search per click

Every filter change used to fire a query; ten quick ticks meant ten requests and a real
risk of GGG's long bans. The popup now opens with one general search, fine-tuning is
free, and one press of `Search` (or `Enter`) runs the selection. The renderer asks the
main process for the remaining budget first and waits out short cooldowns rather than
sending into a block.
**Cost:** results lag a tick behind the UI by one deliberate action. Accepted: the user
asked for it, and it is the only shape that keeps request count proportional to intent.

## D-025 — No rarity filter, ever (except uniques)

`rarity: normal` on a mercenary warrant returned zero while the trade site's `Any`
returned hundreds — warrants have no trade rarity. Searching without a rarity filter
also deleted the "retry without rarity" fallback, halving the cost of those checks.
Uniques keep `rarity: unique` because the name already identifies them.
**Cost:** a rare's market includes magic/normal copies of the same category. The trade
site behaves the same way when rarity is left on Any.

## D-024 — One stat group, and degrade by halving

`AND/OR/NOT` groups are the fast road to "search is too complex". Every Sarn query is a
single `and` group (audited). If GGG still refuses, the client halves the filter list and
retries, keeping skills ahead of supports, and reports `reducedFrom`.
**Cost:** a very specific search silently becomes a broader one — but visibly, via the
`reduced` chip, and only after GGG refused the full set.

## D-023 — Mercenary skills are presence filters

Warrants print skills and supports as plain lines; GGG indexes them as
`mercenary.skill_*` / `mercenary.support_*`. They are matched by name (tolerating the
game's `(Tier: 3)` and the site's `(Tier 3)`) and attached to the skill of their section.
**Cost:** the same support under two skills appears once (our query is a flat AND).

## D-022 — Rate-limit history is shared with scripts

Every process that loads the trade HTTP module restores `%APPDATA%\Sarn\rate-limit.json`
by default. Verification scripts were starting with an empty budget and bursting into
1 800 s bans that the app itself would never cause.
**Cost:** a script can now be blocked by the app's recent activity — which is the point.

## D-021 — Price checks start unfiltered

Six stats ANDed at the affix band floor still matched **zero** quivers, while the
category held 2,239. A price check that answers "nothing" is useless, so the default
is the category market (or the unique by name) and stat filters are opt-in. Ticking a
row uses the affix band floor, which means "this tier or better"; the slider and the
number field let the user tighten deliberately.
**Cost:** the headline count describes the category, not the exact item; the user must
tick what matters to them. That is the honest trade.

## D-020 — Uniques are filtered by rolls, not just by name

A unique's price depends on its rolls, so the stat filters apply to uniques too and the
slider starts at the user's own roll. A name-only search looked tidy but answered the
wrong question ("what does this cost?" instead of "what is *mine* worth?").

## D-019 — Auto-copy: one synthetic Ctrl+C per hotkey press

Users should not have to press Ctrl+C and then a hotkey. The app now sends one Ctrl+C
itself, exactly like Awakened, then reads the clipboard once. Only when the game has
focus, never in a loop, toggleable in Settings, and documented in TOS-NOTES.
**Cost:** Sarn now synthesises input; that is a real (small) escalation of what the app
does and must stay limited to this one keystroke pair.

## D-018 — Cache trade responses for 300 s

Re-checking the same item, or re-running the same query after a filter toggle, should not
cost a request. Awakened uses the same 300 s TTL. Cache hits bypass the limiter entirely.
**Cost:** a listing that sells within 5 minutes still shows until the entry expires; the UI
marks results as `cached`.

## D-017 — POESESSID is supported, encrypted, and opt-in

Account-scoped limits are the only way a distributed app avoids every user competing on a
shared IP bucket. The token is a full session, so: Electron `safeStorage`/DPAPI, mode 0600
file, never in `settings.json`, never logged, host-checked before the cookie is attached,
removable in one click.
**Cost:** one more local secret to protect; if DPAPI is unavailable the feature refuses to
store rather than falling back to plaintext.

## D-016 — One search per check; widening is a button

The automatic ladder fired up to three searches for a single hover. GGG's search budget
is `5/10s, 15/60s, 30/300s`; the 300-second bucket is the real ceiling (≈6/min
sustained), so retries cost three times what they appear to. One check is now one
search, and "Search wider" is a deliberate extra request.
**Cost:** a rare with no close matches needs one click to see anything; in exchange a
user cannot burn a 30-minute lockout by hovering quickly.

## D-015 — `net.request` in the app, `node:https` in scripts

Chromium's network stack inside the running app would not complete a JSON POST, while
the same request succeeded from a bare Electron app and from Node. `net.request` is
the Electron-supported path for main-process HTTP, so the app uses it and scripts keep
Node's stack. Both share the same limiter and response shape.
**Cost:** two transports to keep in sync; the `send()` shim normalises them.

## D-014 — Sliding-window limiter, not just spacing

Spacing requests 2.5 s apart still allows 24 searches a minute; GGG's bucket is 15 per
60 s. The limiter tracks its own history per policy against the published rules, adopts
the server's real numbers from headers, and refuses to start a check when the next
legal slot is minutes away. Blocks persist so a restart does not forget a cooldown.
**Cost:** more code, and a `rate-limit.json` in userData; verified by 11 unit tests.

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
