# Changelog

## 0.69.0 — 2026-12-09 — Awakened-style affix boxes

- Reverted the two-handle range experiment. Affix rows now use **min** and **MAX**
  numeric boxes; MAX is empty by default = unlimited. Better/higher-tier items are no
  longer hidden by a default ceiling.
- Min stays prefilled with the relaxed floor (tier floor / roll margin). Tier badges
  (T1/T2/…) remain.
- Removed the range-ladder plans: the available PoE 1 tier data is from 2022 and does
  not match the current league, so a full ladder would show wrong maxima.

## 0.68.0 — 2026-12-09 — two-handle ranges, faster hotkey path

- Affix filters now use a **two-handle min/max slider** instead of a minimum slider
  plus typing boxes. The default starts one step outside the rolled tier; the handles
  can extend 30% of the tier span farther out on each side.
- Uniques use the same control with **exact** affix bounds, recovered from the fetched
  listings (or the printed advanced range). No ±30% extension for uniques.
- The first check used to pay for focusing the game through a fresh PowerShell process
  (~250–300 ms), parsing the 2 MB stat list and the item catalog. Focus is now a warm,
  persistent helper, it is skipped when the game is already foreground, and stats/items
  are preloaded at startup.
- Range defaults are part of the first query, not just a UI afterthought.

## 0.67.1 — 2026-12-09 — exact cluster passive counts

- Large clusters now pin the **exact** passive count: 8 is `8..8`, 9 is `9..9`, 10 is
  `10..10`, 11 is `11..11`, 12 is `12..12`. The old `max: 8` could mix in 7-passive
  junk; the old 9–11 exact rule already existed but 8 was wrong.
- Medium 4 and 5 remain a deliberate `4..5` range — both allocate 2 notables + 1 socket
  for 4 points. Every other size is exact.
- Small 2 is `2..2`; Small 3 is `3..3` + `ilvl >= 84`.
- Added a 9-passive Large regression fixture/test.

## 0.67.0 — 2026-12-09 — cluster jewels

- Dedicated cluster-jewel pipeline instead of the generic rare parser:
  - passive count from `enchant.stat_3086156145`;
  - exact small-passive grant option from `enchant.stat_3948993189|<option>`;
  - each notable from its `explicit.stat_*`;
  - `ilvl >= 84` for 12/6/3-passive effect bases;
  - 8-passive Large defaults to max 8; 4/5-passive Medium to max 5; 2-passive Small to max 2;
  - Voices pins `explicit.stat_1085446536` (Small Passives which grant nothing).
- Cluster filters are editable in the popup (passives, grants, notables, ilvl, Voices count).
- Rare clusters with only enchant/notable lines no longer fail with `no-mods`.
- Verified against the live trade API: option grant, notables, passive max, and ilvl filters.

## 0.66.0 — 2026-12-09 — blueprint filters and unique dust

- Blueprints parse `Wings Revealed`, `Escape Routes Revealed` and `Reward Rooms Revealed`
  and expose them as trade `heist_filters` sliders (set the slider to the max for a fully
  revealed blueprint).
- Blueprint job requirements (`Demolition`, `Trap Disarmament`, `Agility`, …) are listed as
  optional filters; tick one to require that job level.
- Unique cards show the **Kingsmarch disenchant (Thaumaturgic Dust)** estimate, using the
  PoEDB value table and the exact formula. When the tooltip has no item level, ilvl 84 is
  assumed and labelled.
- Added `scripts/fetch-dust.mjs` and `data/poe1-dust.json` (1522 uniques).

## 0.65.0 — 2026-12-09 — deliberate Alt+S timing, cleaner unique OCR

- `Alt+S` now waits for Alt/Ctrl/Shift release, then **1 second** before opening the
  snipping overlay; after selection it waits **0.7 seconds** before OCR. No more instant
  race between the hotkey, the overlay and the clipboard.
- Removed the automatic OCR fallback — if the selected image cannot be read, Sarn says so
  instead of pricing a guessed screen region.
- Selected images are upscaled 3× instead of 2×.
- Numberless unique modifiers are parsed: the Ceinture of Benevolence line
  “Non-Unique Utility Flasks you Use apply to Linked Targets” now appears as a filter.
- Unique names use the trade index's canonical casing (Ceinture of Benevolence).
- **Colour-aware rarity**: OCR line boxes sample the item-name colour (white/blue/yellow/
  orange). Unique-orange can recover a missed/mangled name when the base has exactly one
  unique; magic/rare colours correct ambiguous cases.

## 0.64.1 — 2026-12-09 — lens returns after closing the panel

- Fixed the “clicked S once, then it never came back” state: closing the companion
  explicitly (X, Hide overlay, hotkey) now restores game focus, which brings the lens
  back. Click-away still respects another app’s focus instead of stealing it.
- The foreground watcher now restarts itself if its PowerShell helper exits, instead of
  leaving `focused=false` forever.
- Added `game-focus` entries to `hotkey-debug.log` for future diagnosis.

## 0.64.0 — 2026-12-09 — lens follows game focus

- The lens now tracks the **foreground window**, not just the game process. Alt-tabbing
  out hides the S; focusing Path of Exile brings it back. The tray icon remains.
- Tray tooltip/menu distinguishes **focused**, **running (not focused)** and **not running**.
- Game focus now uses Win32 `SetForegroundWindow` with the Alt/thread-input unlock;
  `AppActivate` could report success without actually focusing. This also makes the
  synthetic copy after `Alt+S` reliable.

## 0.63.0 — 2026-12-09 — lens icon, tray, game-aware visibility

- App and installer now use the same circular S lens icon (`build/icon.ico`).
- A tray icon is always present: **Open Sarn** and **Exit Sarn**, with a tooltip that
  shows whether Path of Exile is running. This is also the exit path when the lens is
  hidden.
- The lens is visible **only while a `PathOfExile*` client process is running**; when the
  game exits, the lens/companion/task/price overlays hide. When the game starts, the lens
  comes back. `Ctrl+Shift+H` still opens the companion when the lens is hidden.
- Launcher processes are ignored; PoE 1 and PoE 2 client names both match.
- Installer wizard/shortcuts now carry the S icon instead of the default Electron icon.

## 0.62.0 — 2026-12-09 — OCR sliders + first installer

- OCR-derived filters get a visual slider band around the printed roll, so the price
  panel keeps its normal layout instead of showing bare number boxes.
- Settings now has an **Updates** card: shows “up to date” or “update available”, downloads
  automatically, shows progress, and offers **Restart & update** when ready.
- Installed builds check GitHub releases on startup; portable/dev builds show
  “Installed build only”.
- First installable test build: NSIS setup + portable exe for a friend to test.
  Unsigned, so Windows SmartScreen may warn once.

## 0.61.1 — 2026-12-09 — Electron 45 clipboard fix

- `Alt+S` now actually opens the snipping overlay. Electron 45 removed
  `clipboard.readImage()`, so the baseline read threw **before** `ms-screenclip:` was
  launched. Switched to the async `clipboard.read()` / `ClipboardItem.getType()` API.
- Verified: `ms-screenclip:` opens the Windows overlay, and a clipboard image is read
  back through the new API.
- `Alt+D` is unchanged (exact copy only).

## 0.61.0 — 2026-12-09 — Alt+D exact, Alt+S select

- Corrected the split: `Alt+D` is strictly the exact clipboard price check again, with no
  automatic OCR fallback.
- `Alt+S` opens the Windows snipping overlay directly; drag around the tooltip and only
  that selected image is OCR'd. This is the deliberate mode for glass cases/previews.
- Removed the `Alt+Shift+S` binding; focus restoration before copy remains.

## 0.60.0 — 2026-12-09 — one key, copy then snip

- `Alt+D` is the only price-check entry point again. It first tries the exact clipboard
  copy. If nothing was copied (glass case, preview, focus failure), it automatically opens
  the Windows snipping overlay, OCRs the selected region and prices that.
- Removed the separate `Alt+S` and `Alt+Shift+S` bindings.
- Game focus is still restored before every copy, so the copy step and the fallback work
  back-to-back.
- Snip images are upscaled 2× and deleted after OCR.

## 0.59.0 — 2026-12-09 — manual selection OCR

- New `Alt+Shift+S`: opens the Windows snipping overlay, waits for the selected image,
  upscales it 2× and OCRs **only that region**. This is the reliable fallback for wide
  unique tooltips the automatic crop cannot frame.
- `Alt+D` remains the exact clipboard path; `Alt+S` remains the automatic screen check.
- After a snip/OCR, game focus is restored so a following `Alt+D` still copies.
- Snip images are deleted after reading.

## 0.58.1 — 2026-12-09 — Alt+D focus after Alt+S

- Root cause from the hotkey log: after `Alt+S` the game could lose foreground, so
  `Alt+D` sent Ctrl+C to the desktop and reported “nothing copied”.
- The price popup was calling `moveTop()` after `showInactive()`, which can activate the
  popup on Windows. Removed — always-on-top already keeps it over the game.
- Before every auto-copy and after OCR, Sarn now activates the game window explicitly
  (WScript `AppActivate` on `Path of Exile` / `Path of Exile 2`).
- OCR retries widen progressively: cursor crop → full-width band → full display, each
  upscaled, keeping the read with the most name/mods. This covers wide unique tooltips.
- Unique variants: `Foulborn Berek's Respite` is recognised as unique `Berek's Respite`
  with the variant flag.

## 0.58.0 — 2026-12-09 — universal screen items

- OCR base detection now uses the trade item index metadata (`base → group`) instead of
  assuming a tooltip shape:
  - exact base line (white/normal, rare/unique base line)
  - embedded base in a magic name (`Continuous Jade Flask of the Hare`)
  - suffix fallback for OCR-garbled bases
- Rarity/class inferred from the group: currency, cards, gems, flasks, jewels, maps,
  weapons/armour; white one-line items are priced by base.
- Bare stash labels are refused: a currency/card/gem name with no tooltip description is
  not treated as an item (stops the “Scroll of Wisdom” false positive).
- Tests cover rare, unique, magic flask, white one-line, currency label and UI noise.

## 0.57.1 — 2026-12-09 — magic item tooltips

- Magic items print the base **inside the name** (`Continuous Jade Flask of the Hare`),
  not on a separate line. The screen parser now finds a known base inside the name line,
  marks the item Magic, and maps the class (`Jade Flask` → Flasks).
- Fixes `Alt+S` refusing normal magic flasks/weapons with “No item tooltip found”.
- Added a magic-flask test (name, base, class, mods).

## 0.57.0 — 2026-12-09 — screen check reliability

- `Alt+S` no longer OCRs the whole monitor. It captures a **1300×1000 crop around the
  cursor, biased upward** (where PoE opens tooltips), **upscales it 2×**, and OCRs that.
- If the crop misses the tooltip, Sarn retries the full display and keeps whichever read
  produced more real mods.
- Fewer HUD/stash lines in frame, better recognition of the gold item name and stat text.
- Verified against a displayed tooltip: name, base, class and mods come through the real
  screen-capture path.

## 0.56.2 — 2026-12-08 — warrant regression + OCR block selection

- **Mercenary Warrants work again.** The new Map Fragments → bulk-currency routing
  swallowed them (`Item Class: Map Fragments`), returning `unsupported-kind`. Warrants
  are now excluded from currency routing via `shouldPriceAsCurrency()`, and
  `npm run warrant:test` locks the behaviour.
- `Alt+D` while a Sarn window has focus now blurs it and retries the copy instead of
  silently reading an old/empty clipboard; external focus produces a clear message, and
  an empty clipboard says so instead of “Unknown reason”.
- OCR block selection: picks the base occurrence surrounded by real mods, not the price
  window/stash label; bare numbers and UI lines no longer become filters; one noisy line
  does not end the block; mod text is normalized (case, leading punctuation, `+` kept).

## 0.56.1 — 2026-12-08 — screen check reads real tooltips

- Fixed why `Alt+S` failed on a normal quiver: in-game tooltips have **no `Rarity:` or
  `Item Class:` line**. The parser now finds the base type from the trade item index (or a
  class suffix), takes the line above it as the item name, infers rare/unique/normal, and
  maps the class (Quivers, Bows, Boots, …).
- Uniques are recognised against the trade item index; rares search by base + mods.
- Copied-text metadata still works when present.
- Added a test for the real tooltip shape (name + base + stats, no metadata).

## 0.56.0 — 2026-12-08 — screen check (Alt+S)

- **New global hotkey `Alt+S`**: screen check for items whose tooltip cannot be copied
  (glass-case previews, heist reward displays). It captures the display, runs Windows'
  built-in OCR locally, rebuilds the item name/base/mods and sends it through the normal
  price pipeline. `Alt+D` is untouched.
- OCR needs the tooltip visible; it refuses to price arbitrary screen text. The temporary
  screenshot is deleted after reading.
- OCR is strongest on item names and base types; mods are best-effort because PoE's font
  produces occasional character errors.
- Hotkey is editable in Settings; the OCR helper is packaged outside the asar.
- `npm run ocr:test` covers unique / rare / currency / no-tooltip parsing.

## 0.55.1 — 2026-12-08 — price colour, not weight

- Listing price amount keeps the brass colour, but drops to 400 weight (was 500/white).
  Same hierarchy, without the heavy “cheap” look.

## 0.55.0 — 2026-12-08 — Companion density pass

- Compact hero: full character name, level/class, area and act in one tight card.
- Eye/pin status icons instead of text labels; grey when inactive, green when active,
  tooltips on hover.
- Character add/remove removed from the hero; Sarn follows the character in the log.
- Tighter task rows, no repeated “quest” meta.
- Mini panel checkbox is empty until the task is actually done.
- Listing prices use brass body text instead of the heavy display-serif number.

## 0.54.1 — 2026-12-08 — full quest database pulled

- **`data/poe1-quests.json`**: all 78 quest pages fetched through the wiki API with act,
  required flag, boss, key items and area links (`scripts/fetch-quests-db.mjs`,
  `npm run data:quests`).
- Coverage check against the tracker: 51/78 quests match an objective by name/boss/items.
  The remaining list is mostly aliases already covered (Bandit Lords → Kill Alira/Kraityn/Oak,
  Marooned Mariner → Fairgraves, No Love for Old Ghosts → Ossuary respec) plus a handful of
  flavour quests still to add (The Root of the Problem, Lighting the Way, The Silver Locket,
  The King's Feast, Aiding an Archivist).
- Source note: the wiki **Cargo API returns MWException**, so the normal MediaWiki API is
  used for both rewards and quests.

## 0.54.0 — 2026-12-08 — /passives is the skill-point source

Verified in the real client log: the `/passives` command output **is written to
Client.txt**:

```
49 total Passive Skill Points (49 allocated)
7 Passive Skill Points from quests:
(1 from The Dweller of the Deep)
...
```

Sarn now parses those lines and ticks the **exact** quest objectives, not a guessed next
one. It also replays them on startup. Nothing else needs to be typed.

- Quest names from `/passives` are matched to objectives via a `quest` field generated
  from the wiki's canonical reward table.
- Added `data/poe1-wiki-rewards.json`, generated by `scripts/fetch-wiki-rewards.mjs`
  from <https://www.poewiki.net/wiki/Passive_skill>: 23 skill quests / 24 points and 10
  respec quests / 20 points. The audit cross-checks the tracker against both totals.
- Data notes: the wiki **Cargo API is currently broken** (MWException), so the normal
  MediaWiki parse API is used. `/passives` output is captured; zone and NPC lines are
  localized by the client, so dialogue triggers only work on English clients for now.

## 0.53.1 — 2026-12-08 — wiki reward tables as source of truth

Quest rewards now follow the wiki's canonical tables instead of the walkthrough's tags:

- **Passive skill points**: 23 quests + 1 for killing all three bandits = **24**
  (<https://www.poewiki.net/wiki/Passive_skill#Passive_skill_points_as_quest_rewards>).
  Fixed: the bandit quest gives **1**, not 2; **Through Sacred Ground** also grants a
  **skill point** (it was respec-only); the Act 2 point is **The Way Forward**, not Alira.
- **Passive refund points**: 10 quests × 2 = **20**
  (<https://www.poewiki.net/wiki/Passive_skill#Passive_skill_refund_points_as_quest_rewards>).
- **Malachai grants no skill point** — the only Act 4 skill quest is An Indomitable Spirit
  (Deshret). The audit now asserts this explicitly, plus 23 skill quests / 24 points / 20
  respec points.

## 0.53.0 — 2026-12-08 — every organ is tracked

- **Harvest is fully split**: Piety (not an organ) → the **three organ guardians** —
  **Doedre (Lungs)**, **Maligaro (Heart)**, **Shavronne (Entrails)** → deliver the three
  organs to Piety → **Malachai in The Black Core**.
- Each organ has its logged death text as a trigger:
  - Maligaro: "You have murdered... an artist" / "I could have made you... into a wonder"
  - Shavronne: Mora of Umbra — "So ends a traitor"
  - Doedre: Mora of Umbra — "Doedre dies"
  - Piety: her "bigger prey" line
- Dialogue parsing now accepts commas in speaker names ("Maligaro, the Inquisitor" was
  never parsed before), and an objective can carry several dialogue variants.
- Startup replay starts from the **current area's entry**, not the last level-up, so a level
  gained after a boss kill no longer hides that kill from the replay.
- The Black Core is its own Act 4 area; Malachai lives there rather than in the organ arena.

## 0.52.0 — 2026-12-08 — dialogue-driven progress

NPC dialogue is in Client.txt, so it is now a first-class progress source:

- **Completion triggers**: 38 objectives have a logged dialogue line — Sin's post-kill lines
  (Tukohama, Abberath, Tsoagoth/Brine King, Ralakesh, Gruthkul, Arakaali, Yugul,
  Solaris/Lunaris) and 30 quest turn-ins mined from the wiki walkthroughs (Tarkleigh,
  Nessa, Yeena, Lani, Irasha, …). Boss intro taunts are deliberately not used: they do not
  prove a kill.
- **Startup replay**: the log tail is replayed for dialogue and point lines, so quests
  finished before Sarn started still tick.
- **Passive points**: "You have received a Passive Skill Point / 2 Passive Respec Points."
  ticks the next matching quest objective in the current act.
- **Harvest split** into *Defeat Piety (Abomination)* → *Collect the organs to open the path
  to Malachai* → *Defeat Malachai*. Piety's logged transformation line ticks her step
  automatically, and the organ step is no longer implicit.
- **Pinned mini panel has checkboxes** now; ticking a task round-trips through the tracker
  (covered by a smoke assertion).
- Data v3: 92 objectives, 158 zones.

Note: not every quest prints completion dialogue, and old data IDs are not migrated — after
this update, start once so the log replay can re-tick what it can, then use "Mark earlier
objectives done" / the checkboxes for the rest.

## 0.51.3 — 2026-12-08 — loot stops are optional and honest

- Random-loot stops now say what they give: "Kill The Great White Beast — reward: random
  flask", "Bestel's Epic — reward: rare amulet or belt", trial flasks, jewels, gem rewards,
  and the specific quest orbs (Sun/Moon Orb instead of "progression item").
- They are marked **optional** and skipped by Next up: the Great White Beast, Hailrake
  (Quicksilver Flask) and Bestel's Epic. Main bosses that merely reward a gem (Daresso,
  Malachai, Avarius, Gravicius) stay required — loot is not a reason to call a boss
  optional.
- 16 objectives now carry a reward note; the optional badge is shown in Here/Missed and in
  the mini panel.

## 0.51.2 — 2026-12-08 — no dead ends

When the current area has no checklist row, "Here now" no longer says "Nothing left in this
area" — the actual task there is to move forward, so the card shows the next step
("Nothing here — head on to the next step" + the objective). The separate Next-up card is
suppressed in that case, and the pinned mini panel does the same, showing the onward task
instead of "No tasks here."

## 0.51.1 — 2026-12-08 — quest stages and proof-based ticks

- **Multi-area quest stages are explicit.** Turn-ins that happen in a later area now have
  their own objective: Ribbon Spool + Thaumetic Sulphite → Lady Dialla (Solaris Temple 2),
  Black Venom → Yeena (Bridge Encampment), Ankh of Eternity → Clarissa (Sarn Encampment).
  Pickup and hand-in therefore both appear in the right zone.
- **Proof-based auto-completion.** Some steps are guaranteed by later areas: entering
  **The Belly of the Beast Level 1** proves both Eyes were placed (Kaom, Daresso and
  "Use both Eyes" tick together), and the first zone of the next act proves the previous
  act boss. These arrive marked **auto-detected**; unticking one sticks (the proof is
  remembered).
- Missed objectives you have physically visited are marked **visited**, so "I was there"
  is visible even when the kill is not in the log.
- The log has area entries and level-ups, not boss kills; everything not proven by a gate
  still needs a tick.

## 0.51.0 — 2026-12-08 — full campaign, quiet mini panel

**Campaign data v2** is built from the Exile Companion act walkthroughs (per-zone steps with
reward tags), canonicalised against the wiki's act zone lists:

- **158 zones, 87 objectives** across all ten acts — every main story step plus permanent
  rewards: 24 skill points, 6/3/3 trials, 3 labs, respec points, pantheons, quest items
  (Deshret Banner, Eyes of Fury/Desire, Orbs, etc.).
- The Kaom/Daresso/Malachai stretch is complete: Kaom's Stronghold now lists
  "Kill King Kaom, get Eye of Fury", the Grand Arena lists Daresso, the Harvest lists
  Malachai.
- **Next up skips optional objectives** (labs, trials, respec side quests), so it points at
  the next story step instead of hijacking the guide.
- Build is reproducible: `data/poe1-act-steps.json` is the committed source, and
  `scripts/build-campaign-data.mjs` turns it into `data/poe1-campaign.json`
  (`npm run data:campaign`).

**Mini task panel** now shows only tasks — no area title, act, character or "next up" —
and it defaults to a position beside the **S** lens instead of a screen corner. A load-time
migration re-syncs a stored position with the logged area, so old data cannot make "Next"
point backwards.

## 0.50.0 — 2026-12-08 — pinned task panel

- **"always on"** button in the Companion hero pins a small task panel
  (`always on` → `tasks pinned`). While pinned:
  - click-away or **S** collapses the full Companion into the mini panel instead of
    closing everything;
  - `S` again expands the full Companion and hides the mini;
  - the mini has a **refresh** button (re-reads Client.txt), an **expand** button, and an
    **unpin** button; double-clicking its body expands too;
  - it is draggable, remembers its position (`settings.tasks`), sizes itself to its
    content, and pushes live updates on every area change.
- The mini shows the current area, act, character, unchecked tasks here, and the next
  objective. Pinned state survives restarts.

## 0.49.2 — 2026-12-08 — notes back

The Companion rewrite dropped the Notes card; it is restored below *Next up* (same
autosave, same field).

## 0.49.1 — 2026-12-08 — Companion is the dashboard

- **S always lands on the Companion.** The Campaign tab is gone; the Companion is the
  checklist: character hero (name, class, level, area), *Here now*, *Missed*, *Next up*.
  No act list, no duplicate title, no MB/line-count noise, no manual Refresh inside the
  card (the top-bar button still reads the log once for a health check).
- **Act resolution is sequence-based, not level-based.** The log is replayed in order and
  a repeated zone name stays in the current act; the level band is only a tiebreak when a
  character has no position yet (fresh install/cleared log). A stored position that the
  level makes impossible is repaired on load.
- **"Mark earlier objectives done"** button: for players who install Sarn mid-campaign
  (or on maps), one confirmation marks everything before the current area done. Earlier
  acts are never shown as a to-do list.
- **Class is parsed** from level lines ("Kyhro (Warden) is now level 40") and shown next
  to the level.
- Fixed Act 1 zone order (Lower Prison before Ship Graveyard) and removed the stale
  Campaign view module.

## 0.49.0 — 2026-12-08 — campaign tracking (M2)

The companion now follows the campaign from Client.txt instead of asking for a manual
Refresh:

- **Watcher**: `fs.watch` plus a 2 s size poll, incremental reads, partial trailing lines
  held until their newline, and truncation/rotation handling (a cleared or deleted
  Client.txt re-primes instead of corrupting state).
- **Per-character progress**: characters are learned from level-up lines
  (`<Name> is now level N`), party join lines and death lines are ignored. Progress is
  keyed by character, switchable, and deletable; the store survives log deletion because
  it lives apart from the log.
- **Act disambiguation**: area names repeat between campaign halves (The Lower Prison is
  Act 1 and Act 6). The tracker uses the character's level (>= 40 = second half) and a
  forward-only act cursor, and records the resolved act with each visit.
- **Campaign view** (new rail tab): *Here now* objectives with tick boxes, *Forgotten* —
  unfinished objectives from visited zones and from acts already behind you (so skipped
  optional zones surface too), per-act progress bars, character picker.
- **Campaign data v1**: 10 acts, 45 objectives — 22 skill-point quests worth 24 points,
  6 normal / 3 cruel / 3 merciless trials, 3 labs, respec quests and act-gating quests.
  Facts from the PoE Wiki trial table and the Exile Companion campaign guide; the file is
  overridable from `%APPDATA%/Sarn/data/poe1-campaign.json`.
- The feed's old manual checklist is gone; it now shows the live campaign summary and
  links to the Campaign tab. The one-off "Read log" button remains as a health check.

Limitations recorded: objectives are ticked by hand (the log does not confirm kills),
PoE 2 data is still the skeleton, and character identity depends on a level-up line
appearing in the log (manual add covers a fresh log).

## 0.48.0 — 2026-12-08 — maps are their rolls

Rare, magic and normal maps now go through the same stat pipeline as any other item
instead of a fixed "category + tier" body:

- **Map mods become filters.** Every resolvable monster/player mod gets a row; maps with
  explicit rolls tick up to **two** by default (map roll sets are sparse; more would
  routinely return zero), including numberless mods (chilled ground,
  charge stealing) as presence filters.
- **Tier and bonuses become `map_filters`**: `map_tier` exact, blight/blight-ravaged
  flags, and `map_iiq` / `map_iir` / `map_packsize` / `map_bonus` floors from the printed
  properties ("Item Rarity: +124%", "Atlas Drops: +61%").
- **Too-tight maps relax in two steps**: first the bonus floors are dropped (keeping
  tier and mods) — **bonuses relaxed**; if the roll combination still has no listings, the
  search falls back to the tier market — **rolls relaxed**.
- **Unique maps** search by name only (the printed "Map (Tier N)" line is not a type).

Live on the three samples: Abandoned Solace 307 listings (was tier-only 10,000+),
Ominous Trek 35, Steel Trek falls back to its tier market (its 124% IIR + roll
combination has no current listings).

## 0.47.1 — 2026-12-08 — fewer controls, cleaner fields

- Removed the **category / exact base** chip. The stats/base switch is the only base
  control now; normal and magic items always use their exact base, rares their category,
  uniques name + base.
- Removed the **fractured** chip (search fractured copies only). Base mode already keeps
  the item's fractured stats, and a fractured stat can only exist on a fractured item, so
  the mode covers it.
- **Number fields have no spinner arrows**; the arrows did not fit the 46 px fields. Type
  a value, or drag the slider.

Known tradeoff, recorded honestly: in **stats** mode a rare searches its category, so
"exact base + non-fractured stats" is no longer reachable. Base mode gives exact base with
fractured stats only. If that combination proves useful, it can return as an option inside
the switch rather than a chip.

## 0.47.0 — 2026-12-08 — the stats/base switch

The two chips were the wrong control; a switch says it better:

- The stat card header now has a pill switch — **stats | base**. Left searches the item's
  rolled affixes (default), right searches the base type itself.
- **base** clears every rolled stat, keeps **fractured** stats (they cannot be rerolled),
  and forces the exact base in one motion. Switching back restores the previous stats
  selection.
- The switch is brass-highlighted on the active side and slides with a 140 ms transition.
- **Belt defaults fixed**: the jewellery ruleset now weighs energy shield (0.7) and life
  regeneration (0.5), so a Cloth Belt with life/ES/attributes/resistances ticks all four
  on the first check instead of starting empty. Covered by a synthetic-belt audit.

## 0.46.1 — 2026-12-08 — fractured stats ride along with the base

- **base item** now keeps the item's **fractured** stat filters by default — a fractured
  mod cannot be rerolled, so it is part of what the base is. A magic fractured Ezomyte
  Dagger: base + fractured stat → **51 listings**, base alone → 10,000.
- The **base item** chip is brass-highlighted while that mode is active, and a
  **fractured stats** chip toggles the fractured filters before re-running the base search.
- Notable gotcha confirmed: weapons use the `(Local)` stat twin
  (`fractured.stat_1940865751`), not the global text's id.

## 0.46.0 — 2026-12-08 — the base itself can be the item

Some bases are worth more than their rolls (Simplex Amulet, grown Wombgift bases). Two
changes and an explicit action:

- **Normal items search their exact base type**, not the category. A Simplex Amulet is
  not comparable to every rare amulet; a white base is its type. Magic already did this.
- **Grown normal bases get defaults**: a normal item with explicit mods (grown/crafted)
  now ticks its value stats, with a new premium rule for `+# to Level of all … Skill
  Gems` (weight 1) on jewellery and caster weapons.
- **"base only" chip** in the stat card: clears every stat and min/max, forces exact base,
  and runs one search. For the Simplex Amulet sample that is **3,326 listings** versus 0
  with the tight roll filters.

## 0.45.0 — 2026-12-08 — wombgifts and Valdo maps

Two more tradeable shapes, both verified live in Covens:

- **Wombgifts** (currency rarity, "grow into an X item on the Genesis Tree") are searched
  by category `wombgift` + type (`Provisioning Wombgift`). The popup shows the Hiveblood
  cost and what it grows into: 10,000+ listings, first 1 alch. Item level is not a usable
  filter here (min/exact both return the whole market), so the listing rows carry it.
- **Valdo maps** are rare maps on a fixed base: type `Valdo Map` + category `map`. The
  rare name ("Death Vault") is not searchable — GGG answers "Unknown item name" — so it
  is not sent. Map area and the reward line are shown in the subtitle. 10,000+ listings,
  first 1 alt.

## 0.44.0 — 2026-12-08 — unique jewels

Three jewel shapes that needed their own handling, all verified live in Covens:

- **Watcher's Eye** (and any unique with a real name): name + base search; all five aura
  mods resolve to trade stats (cold damage while affected by Hatred, reflected physical
  prevention, …). 10,000+ listings, first 1c.
- **Unidentified unique** ("Timeless Jewel", no printed name): searching the generic base
  as a name is invalid, so it now searches **type + rarity unique + identified:false**.
  135 listings, first 40c.
- **Timeless Jewel seed** ("Denoted service of 4195 dekhara in the akhara of Balbala"
  resolves to GGG's `explicit.pseudo_timeless_jewel_balbala`). Ticking that row sends an
  **exact** value (min = max = 4195), because a seed range mixes outcomes: 8 listings.

"Note: ~b/o …" lines stay out of the mod list; `Unidentified` now appears in the item
subtitle.

## 0.43.1 — 2026-12-08 — signed rolls

More viscera shapes exposed three problems with negative stats:

- **Signed ranges were not parsed.** "Fire Exposure you inflict applies an extra
  -5(-6--4)% to Fire Resistance" kept its range in the mod text; the range regex only
  understood positive numbers. It now handles signed bands, giving roll -5 and bounds
  -6..-4.
- **Sign-insensitive matching.** The game prints "-5", the trade stat text is "+#%".
  Signs before a placeholder are now ignored when comparing, so the stat resolves to
  `implicit.stat_2356684802`.
- **Negative bands no longer clamp max to 0** (the reduce seeded at 0).
- **Pseudo guard:** "…applies an extra +#% to Fire Resistance" and "Minions have +#% to all
  Elemental Resistances" no longer pollute the player's total-resistance aggregate.

Verified live in Covens: Lesser Blazing Skull (head) 1,175 listings, Devourer's Antenna
(arm) 1,302, Greater Flaming Furnace (body) 3,060.

## 0.43.0 — 2026-12-08 — viscera, unknown names, steady popup

**Viscera** were searched in the wrong slot. The clipboard prints a slot line instead of
a base type, and the trade type drops the tier word:

```
Item Class: Viscera
Lesser Pocked Arm
--------
Upper Limb
--------
21(20-30)% increased Evasion Rating from Equipped Helmet and Boots
```

The table hard-coded `Viscera → viscera.body`, so an arm searched the body category and
returned zero. Now: `Upper Limb` → `viscera.arm` (head/arm/body/leg), the query sends
both category and type `Pocked Arm`, the subtitle shows the slot, and the implicit roll is
ticked by default. Live: **1,772 listings**, cheapest 1 alch.

Also:

- The popup has a **420 px minimum height** and ignores sub-6 px size changes, so small
  results no longer make the window twitch; the fit measurement now includes the body
  padding, which was leaving the content 1 px too tall and summoning a scrollbar.
- GGG's `Unknown item name` now surfaces as a clear error card instead of a silent
  "0 buyable now".

## 0.42.1 — 2026-12-08 — Damage over Time in the defaults

DoT was only half-covered: `increased Damage over Time` matched the generic
"increased damage" rule on jewellery and jewels, but **`to Damage over Time Multiplier`
was never ticked**, and weapon DoT rolls fell below the threshold entirely.

- `Damage over Time Multiplier` now scores **0.9** (same tier as attack speed) and
  `increased Damage over Time` **0.7** on every base that can carry them: weapons,
  caster weapons, quivers, jewellery, jewels, cluster jewels, generic fallback.
- Life/res remain 1.0, so they still lead; DoT is ticked when the item actually has it,
  which is exactly the case where it defines the price.
- Audit covers a DoT amulet and a hybrid phys/DoT bow.

## 0.42.0 — 2026-12-08 — defaults follow the base

The first search used one generic weight list, so it could tick mana on a wand or skip
movement speed on boots. Defaults now choose a ruleset from the item class:

| Base | First ticks |
| --- | --- |
| weapon | physical damage, attack speed, crit, added damage |
| caster weapon | gem levels, spell damage, cast speed, spell crit (then weapon stats) |
| armour | life, elemental res, suppression, armour/ES/evasion, movement speed |
| shield | life/res, defences, block/suppression |
| quiver | life, attack speed, added physical, res, crit |
| jewellery | life/res, crit multi, speed, added damage, attributes |
| jewel | life%, crit multi, speed, added damage |
| flask | charge recovery, increased effect, duration |

Roll quality still scales each weight, only rares get defaults, and the audit checks a
wand, body armour, jewel, boots and the real Sharktooth quiver.

## 0.41.0 — 2026-12-08 — panel behaviour: on top, one click, closes when you play

- **The panel can no longer slide behind the game.** It used the default always-on-top
  level and lost the foreground fight when it gained focus; it now uses `screen-saver`
  (same as the lens), re-asserts it whenever it gains focus, and `presentCompanion()`
  calls `moveTop()`.
- **One click on S when the panel is open but not focused brings it back** instead of
  hiding it. The toggle now hides only when the panel is actually focused; Hide/Esc are
  always available.
- **Clicking away in the game hides the panel** through the existing global mouse hook
  (clicks on the lens are excluded, so S still toggles). New setting under Companion:
  *Close when clicking away* — on by default; off means only S, Esc or Hide close it.
- Smoke covers: hide-button → reopen (`panelReopened`), topmost (`panelTopmost`), and the
  new toggle existing + persisting (`closeAwayToggleWorks`, `closeAwayStored`).

## 0.40.7 — 2026-12-08 — teardown, properly this time

`0.40.6` was premature: the abort returned on the next run. Two changes since, five
consecutive smoke runs exit 0:

- the `sarn-icon` handler serves icons from a **buffered file read** instead of
  `net.fetch(file://…)`, so no network-file fetch can be in flight during teardown;
- smoke leaves with **`app.quit()`** (windows close, renderer work drains) plus a 4 s
  `app.exit()` fallback, instead of `app.exit()` immediately after `SMOKE_OK`.

## 0.40.6 — 2026-12-08 — quiet exit (superseded)

Smoke sometimes aborted with `exit 134` *after* printing `SMOKE_OK`. The harness calls
`app.exit()` directly, which skips `before-quit` — so the `sarn-icon` protocol handler
was still registered while Node tore the environment down. Shutdown is now one
`shutdownCleanly()` routine used by `before-quit` **and** by the smoke exit paths
(unhandle protocol, flush icon manifests).

## 0.40.5 — 2026-12-08 — Hide overlay → S reopens it reliably

The rail's "Hide overlay" button hid the panel, and clicking the lens afterwards did
nothing on a real machine. `showInactive()` does not always resurrect a hidden
always-on-top window on Windows — the same quirk that lost the lens earlier.

- `presentCompanion()` now owns the open path: try `showInactive()`, then, if the window
  still is not visible, `setFocusable(false)` → `show()` → `setFocusable(true)` (a
  window that cannot be focused cannot take the game's foreground) and `moveTop()`.
- The click-through recovery uses the same helper.
- Smoke drives the exact user path: click `#btn-hide`, assert it hid the panel, then open
  from the lens and assert it is visible again without being focused
  (`panelHiddenByButton`, `panelReopened`, `panelStaysInactive`).

## 0.40.4 — 2026-12-08 — opening the panel no longer tabs you out

Clicking the S used `companionWindow.show()`, which **activates the panel**. Activating a
window above a fullscreen-ish game makes Windows deactivate the game and reveal the
taskbar/Start menu — exactly the "I got alt-tabbed" effect.

- The panel is now opened with `showInactive()`: it appears, stays on top, and leaves the
  game in the foreground. The first real click inside the panel focuses it as usual, so
  typing still works when you want it.
- Disabling click-through during that open uses `setClickThrough(false, { focus: false })`
  so the recovery path does not steal focus either.
- Smoke hides and re-opens the panel, then asserts it is **not** focused
  (`panelStaysInactive: true`).

## 0.40.3 — 2026-12-08 — drag crash fixed

`moveIcon()` used `ICON_SIZE` but `main.js` never imported it, so the first drag threw
`ReferenceError: ICON_SIZE is not defined` and Electron showed the main-process crash
dialog. Imported from `window.js`; smoke now calls `moveIcon()` directly and asserts the
window moved (`moveIconWorks`), so the drag path cannot rot untested again.

(0.40.1–0.40.2 were the opacity row layout pass: full-width slider under the label.)

## 0.40.0 — 2026-12-08 — move the lens anywhere, dim it, and it stays

- **Drag the S anywhere**: press-and-drag on the circle moves the window (4 px movement
  threshold), a press without movement still opens the companion. Position is clamped to
  the display under the cursor.
- **Position is actually remembered now**: `rememberPosition()` listened only to Electron's
  `moved` event, which is macOS-only — on Windows the lens position was never saved. It
  now listens to `move` as well, debounced.
- **Lens opacity slider** in Settings → Appearance (30–100 %, default 100). Applied live
  through `setOpacity()`, persisted in `appearance.iconOpacity`. Opacity changes are
  window compositing only — no display-mode change, so none of the earlier monitor
  flicker risk.
- Smoke asserts the slider exists, that 60 % reaches both the settings file and the real
  window, and that a moved lens lands in `settings.icon`.

## 0.39.1 — 2026-12-08 — the S never leaves

The lens is the only way into Sarn, and hiding it depended on `showInactive()`
resurrecting an always-on-top, `focusable: false` window later. That path failed on a
real machine: click once → panel opens, lens gone; close the panel → lens never comes
back. `0.39.0` fixed one trigger (click-through) but not the design.

- **The lens is never hidden.** Opening or closing the panel no longer touches its
  visibility; every panel transition calls `revealLens()`, which only acts if the lens is
  somehow invisible.
- **Escape closes the panel** instead of turning click-through on — that left a visible
  but unclickable panel with the lens already gone, which also looked like the app had
  vanished.
- **The window is shaped to a circle** (`BrowserWindow.setShape`) so the rectangle around
  the S cannot appear even on systems where transparent windows composite as an opaque
  rounded square.
- Smoke now requires the lens to be **visible while the panel is open** and after it
  closes (`lensVisibleWithPanel`, `lensRestored`).

## 0.39.0 — 2026-12-08 — clean lens, and the S can no longer vanish

- **Rectangle halo around the lens**: the circular button carried an outer box-shadow
  (`0 8px 22px`), and a 56×56 window clips it into a visible square. The lens now uses
  inset shadows only; the circle is a circle on any background.
- **"Click the S once and it never comes back"**: the companion was being opened while
  click-through was on. The panel then ignored the mouse, so it could not be closed, and
  the lens was hidden while it was open — the app looked gone. Opening the companion now
  turns click-through off first (opening it is an explicit request for the mouse), and
  closing restores the lens.
- Smoke asserts the recovery: with click-through forced on, `showCompanion()` must leave
  it off with a visible panel, and the lens must return after hiding.

## 0.38.3 — 2026-12-08 — shorter listing rows, more on screen

- Row padding 8 → 4 px vertical, list gap 6 → 4 px, the price column 64 → 58 px and the
  expanded detail's padding trimmed. A row is now ~32 px instead of ~48 px, so roughly
  half again as many listings fit before scrolling.
- The 22 px coin and the 13.5 px mod text stay as they are — this only takes back the
  empty space around them.

## 0.38.2 — 2026-12-08 — readable mod rows, aligned coins

- Expanded listing text: mod rows 11.5 → **13.5 px**, the account/base line 10 → **12.5
  px**, roll deltas 10.5 → **12.5 px**. On a high-DPI laptop this is the difference
  between "mod list" and "grey mush".
- Price coins are now centred against the number (`.price` is an inline-flex row with
  `align-items: center`); they were baseline-aligned flex items, which put the icon above
  the digits. Inline coins elsewhere use `vertical-align: -0.18em` for the same reason.

## 0.38.1 — 2026-12-08 — clean shutdown

Two shutdown-time races caused an intermittent native abort (`exit 134`) *after* a
successful run:

- the icon manifest was written from a `process.on('exit')` handler, i.e. during Node
  teardown;
- the `sarn-icon` protocol handler was still registered while the environment went away.

Both now happen in `before-quit` instead (flush manifests, `protocol.unhandle`), and
smoke runs skip icon warming entirely so a test does not fight 635 background downloads
on exit. Three consecutive smoke runs exit 0.

## 0.38.0 — 2026-12-08 — listing rows fit on one line, bigger coins

- The listing row is now a single line: price, then the item name, then `ilvl · listed`
  pinned to the right. **The name truncates with `…`** (full name in the tooltip) while
  the ilvl and age always stay visible.
- Listing currency coins grew from 16 → **22 px** so `3 [divine]` reads as one unit
  instead of a number with a speck next to it.
- Expanded rows unchanged: account · base type, then the mod list.

## 0.37.1 — 2026-12-08 — filters pinned with the item

The stat filter card moved into the pinned area, as requested: the item name **and** its
filters stay put while only the listing list scrolls. You can nudge a slider and the
list stays where it is — the Search button never leaves the screen either.

- `.price-fixed` stacks the summary and filter cards (8 px gap); `.price-scroll` now
  contains the listings card alone for item checks, and the bulk card for currencies.
- The auto-fit height includes both pinned cards, so the window grows for long filter
  lists and the listing area gets what is left.

## 0.37.0 — 2026-12-08 — the item stays put while the list scrolls

Long results no longer drag the whole popup under the cursor:

- The item card (name, and for currency the price and trend) is **pinned** at the top;
  only the stat filters and listing list scroll beneath it.
- Filters stay in the scrolling region, so the pinned area stays small and the item
  can't disappear while you nudge a slider.
- Scroll position is preserved across redraws (it now lives on the inner scroller, not
  the popup body).
- The auto-fit measurement was wrong for the new layout — it read the scroll viewport
  instead of the content, so a short list over-sized the window (832 px for 718 px of
  content). It now measures the inner stack.

## 0.36.0 — 2026-12-08 — bigger text, leaner bulk cards, coloured trends

- **Bulk popups lost the Search button** — there is nothing to filter on a currency, and
  the data source ignores it. The "Press Alt+D…" hint is gone from every popup; the
  hotkey is a one-time lesson, not a footer.
- **Type scale up across the board** for laptop screens: body 13 → 14.5 px, item title
  16 → 18 px, listing prices 15 → 17 px, the checked item's price 14 → 18 px, listing
  names 12.5 → 14 px, sibling rows 12 → 13.5 px, small text 11.5 → 12.5 px, eyebrows
  9.5 → 11 px.
- **Coins and icons grew with the text**: price coins 14–15 → 16 px, sibling icons
  22 → 24 px, so chaos and divine are distinguishable at a glance.
- **Volume trend is coloured like a market board**: green `+27.32% 7d`, red `-6.11% 7d`
  (`.trend.up` / `.trend.down`; swap the up colour for brass in one line if you prefer
  gold for gains).

## 0.35.1 — 2026-12-08 — icon protocol actually serves

The local icon path shipped in 0.35.0 had three small breakages that were invisible until
the smoke assertion ran against an existing icon:

- the icon-store tail was written as one escaped line, so `module.exports` never ran and
  `iconsDir` was undefined in the protocol handler;
- `main.js` used `pathToFileURL` without importing it;
- the handler now returns `net.fetch(file://…)` instead of hand-built responses, which
  gives the renderer a proper content type.

`npm start -- --smoke` now fails if `sarn-icon://icons/chaos.png` is not served when the
file is cached, so this cannot regress silently.

## 0.35.0 — 2026-12-08 — icons live in Sarn, not on the CDN

Every currency, fragment, card and oil icon from GGG's static data is now downloaded
into `%APPDATA%\Sarn\cache\icons\` and served locally.

- A privileged `sarn-icon://` protocol serves only that directory (`Content-Type:
  image/png`, immutable-ish caching), and the price window's CSP allows the scheme.
- 635 icons, three downloads at a time, warmed in the background as soon as the static
  catalogue loads; entries refresh monthly.
- Uncached icons fall back to the CDN URL while the download runs, so the first popup
  after install is never empty.
- Manifest is flushed on exit even if the 400 ms debounce has not fired.
- Smoke asserts the protocol really serves `chaos.png` when the file is cached (skipped
  on a fresh machine).

## 0.34.0 — 2026-12-08 — the price belongs to the item

- The checked currency's price now sits in the **item card**, directly under its name:
  `Buy ≈ 20.27 [chaos coin] each`, with the volume/trend line beneath it.
- The bulk card no longer repeats the price — it only lists the **other items in the
  category** (`Other oils`), which is what it was for.
- Prices now show their **unit coin**: chaos icon under one divine, divine icon above
  it (`9.30 [divine]`, `184.7 [chaos]`), each with a tooltip. The sibling item icons
  already carried titles.
- Volume formatting pinned to `en-US` so `5,876` does not become `5 876` on a
  non-English locale.

## 0.33.0 — 2026-12-08 — currency popup uses the space

- The item card for bulk items is just the **name and its icon** — no "Stackable
  Currency" subtitle, no "buyable now" count (there is no item search behind it).
- **One merged card** instead of two: buy price with the icon, the volume/trend line
  unter it, then the rest of the category — "Other oils" — with the same treatment
  poe.ninja uses: icon, name, price.
- Prices are adaptive: under one divine they show in chaos (`20.27c`, `0.18c`), above
  it in divine (`9.30 div`), converted with the overview's own divine rate. The exact
  chaos value is in the tooltip.
- **Tooltips everywhere**: item icon, every sibling icon and name, and every price.
- The listings card and its empty state are gone for currency checks.

## 0.32.0 — 2026-12-08 — poe.ninja average is the currency price

A single cheapest listing is not a price: it is often one unit at a bait rate. poe.ninja
publishes the average from real trades, which is what a price check should show.

- **Primary source**: poe.ninja's documented economy overview
  (`/poe1/api/economy/exchange/current/overview?league=…&type=…`). Category is chosen
  from the item class and name (Oil, Fossil, Essence, DivinationCard, Fragment, …), the
  line is matched by slug (`Opalescent Oil` → `opalescent-oil`), and the price is
  `primaryValue` in chaos plus the hourly volume and 7-day change.
- Cached 15 minutes on disk and in memory, with a descriptive User-Agent — their docs ask
  for exactly that.
- **Fallback**: live bulk-exchange offers (cheapest five), then `unsupported-kind`.
  Exchange limits still apply and are guarded.
- Divination cards and map fragments now go through the same path.

Verified live:

| Item | poe.ninja | Live cheapest was |
| --- | --- | --- |
| Opalescent Oil | **20.27 chaos** · 5,876/h · +27% 7d | 10 chaos (1 in stock) |
| Intrinsic Catalyst | **0.62 chaos** · 3,036/h | 0.5 chaos |
| Ritual Splinter | **0.23 chaos** · -15% 7d | — |

## 0.31.0 — 2026-12-08 — currency priced at what it costs to buy

Currency checks now answer the question Awakened answers: **what does one cost?**

- Primary source: the live bulk exchange, buy side — `have: chaos`, `want: item`.
  Each offer is a seller's asking price per unit; the cheapest is shown as
  `Buy ≈ 10 chaos each`, with the cheapest five offers listed and their stock.
- GGG's hourly exchange digest is used first when it has the pair (it gives
  `lowest_ratio`/`highest_ratio` for the whole hour), but the endpoint is flaky and
  does not cover every commodity, so a miss falls through to live offers.
- Exchange requests have their own limit (`5:15`, `10:90`, `30:300`, penalties
  60/300/1800 s), so it is seeded in the limiter, offers are cached for 2 minutes, and
  a cooldown above 5 s returns the rate-limited preview without a request.
- A currency the static data does not know (e.g. divination cards) still refuses with
  `unsupported-kind` and zero requests.

Verified: Opalescent Oil → **10 chaos each** (offers 10/18/20/25, stock 29);
Intrinsic Catalyst → **0.5 chaos each** (1c for 2, stock 931).

## 0.30.0 — 2026-12-08 — maps priced by category and tier

Maps are not affix items: the trade site identifies them by **category `map` + tier**,
with a name only for uniques and a fixed type for special bases.

- Tier is read from the printed type line (`Ceremonial Map of Giants (Tier 1)` → 1).
- Blighted / blight-ravaged maps set `map_blighted` / `map_uberblighted`.
- Unique maps search by name (`Rewritten Distant Memory` + tier 16).
- Fixed bases such as `Shaper Guardian Map` search by type.
- Rare/magic map mods are not stat-filtered yet — the price is the tier/base market.

Verified live:

| Item | Query | Listings | Cheapest |
| --- | --- | --- | --- |
| Rewritten Distant Memory | name + tier 16 | 612 | 14c |
| Blighted Map | tier 11 + blighted | 2,120 | 1c |
| Shaper Guardian Map | type | 8,802 | 2c |
| Ceremonial Map of Giants | tier 1 | 4,448 | 60 alch |

Currency, divination cards and map fragments still refuse with `unsupported-kind` —
they need the bulk exchange endpoint, and refusing costs zero requests.

## 0.29.0 — 2026-12-08 — gems priced, everything else refused for free

Twenty real pasted items (gems, maps, currency, cards, fragments, ultimatum) became a
corpus, and it exposed two problems:

- **The parser rejected half of them** (`no-mods`): gems, currency and cards keep their
  information in properties and description blocks, not affix lines. Empty mod lists are
  now allowed when the class says so, and the parser reads gem level (from the property
  block, not the Requirements line), `(Max)`, corruption, transfigured, map tier and
  stack size.
- **Maps slipped past the kind gate** and would have searched with `"Map (Tier 4)"` as a
  base type — two wasted requests per map check, an error card, and exactly the rate-limit
  risk you warned about.

Now:

| Kind | Behaviour |
| --- | --- |
| Gem | **Priced**: `type` = gem name, level exact (or `min` for max-level gems), quality `min`, corruption exact. Verified live: corrupted Empower 3 → 2,508 listings, 2c. |
| Map, currency, card, fragment | **Refused with `unsupported-kind`, zero requests** |
| Passive/stat items | unchanged |

The popup's empty card now describes gems ("Gem — level 3 (max), corrupted") instead of
claiming there are no filters.

## 0.28.3 — 2026-12-08 — uniques with nothing to filter

Putrid Seed (Mycelium Core) has only unscalable/word-number mods, so it cannot produce a
stat filter — and it should not invent one.

- The empty stat card now says "Unique — compared by name and base type." instead of the
  generic "No stat filters for this item."
- The audit keeps the item as a fixture and fails if an unscalable unique ever produces a
  filter.
- Verified live: name + base + `unique` + `available` returns 10,000+ listings, cheapest
  1 alch, currency icons resolve — the checker was already right, only the copy was off.

## 0.28.2 — 2026-12-08 — free values in the min/max fields

The slider spans the affix tier only; the number fields were always free-form, and now say
so:

- A typed value outside the tier band is highlighted in brass, with a tooltip explaining
  that the search uses it anyway. Typing **above** your roll asks for better items;
  typing below includes worse ones.
- The max field is an optional ceiling (`max 40` excludes 41+), removed from the query
  when left empty.
- Guards: values are clamped to ≥ 0, and a ceiling below the floor is dropped instead of
  sending an invalid range.

## 0.28.1 — 2026-12-08 — resistance aggregation locked by a test

No behaviour change: the audit now builds a 40-cold item and fails if it does not resolve
to `pseudo.pseudo_total_elemental_resistance`. Live proof for the record — a 40-cold ring
searches `total ≥ 36` and returns listings with lightning, all-res and fire+cold rolls.

## 0.28.0 — 2026-12-08 — resistances aggregate like the trade site

A cold-res roll already searched the pseudo aggregate, but combined rolls
(`Fire and Lightning`) did not, and `all Elemental Resistances` was counted once instead
of once per element. The aggregate now follows GGG's own arithmetic:

| Mod | Contributes to `total Elemental Resistance` |
| --- | --- |
| `+20% to Cold Resistance` | 20 |
| `+15% to Fire and Lightning Resistances` | 30 |
| `+18% to all Elemental Resistances` | 54 |

Verified against the live API: Thief's Torment (two all-res lines) only stops matching a
pseudo search above **3 ×** its roll, which pins the factor.

Consequences:

- an item with 20 cold res searches `total ≥ 16` and therefore includes all-res and
  combined-res items — the thing you asked for;
- an all-res item searches `total ≥ 48` and compares against genuinely comparable rolls,
  instead of the old `≥ 16` which matched almost everything;
- `Fire and Lightning`-style mods are aggregated instead of matching only their own
  explicit stat.

The audit asserts the three factors (1 / 2 / 3).

## 0.27.1 — 2026-12-07 — centred Search label

`.btn` is an inline-flex box without `justify-content`, so a button wider than its label
left-aligns the text. The Search button now centres it.

## 0.27.0 — 2026-12-07 — compact Search, right-aligned footer, auto height

- **Search is a small centred button** under the stat list instead of a full-width bar.
- **Footer actions sit on the right** (`Open in browser`, `Search wider`).
- **The window fits its content**: the renderer measures the rendered height and asks
  the main process to resize; the window grows for long skill/affix lists and shrinks
  for short ones. The request is debounced and clamped to the work area under the
  cursor (max `display height − 56 px`), and the window is nudged up if growing would
  push it off-screen.
- Smoke shows the effect: the mock item renders at 460×800 instead of the fixed 840,
  and 460×830 with a listing expanded.

## 0.26.0 — 2026-12-07 — league switcher and the Search button where it belongs

- **Search moved under the stats**: a full-width button at the bottom of the stat card,
  always present (even for items with no filters). It reads `Search •` while the
  selection is dirty. The footer keeps `Open in browser` / `Search wider`.
- **League chip is a dropdown**: click `Covens ▾` for an animated list of leagues;
  picking one searches that league in a single request and remembers it.
- The leagues endpoint returns every platform realm (pc, xbox, sony), so the same
  league appeared three times — 24 rows for 8 leagues. It now keeps the PC realm and
  de-dupes: `Covens, Hardcore Covens, Ruthless Covens, HC Ruthless Covens, Standard,
  Hardcore, Ruthless, Hardcore Ruthless`.
- The 3-league list you saw was the smoke mock leaking into the harness; the mock now
  mirrors the real list.
- Smoke clicks the chip and asserts the menu opens with items and a real size.

## 0.25.0 — 2026-12-07 — explicit Search button

Filter changes no longer spend a request at all. The flow is now:

1. `Alt+D` copies the item and runs **one** general search (default stats), so something
   is on screen immediately.
2. Tick, untick, drag sliders, change base/corrupted — the popup updates instantly and
   costs **nothing**. The footer button reads `Search •` while the selection is dirty.
3. Press **Search** (or `Enter`) once to run the final query.

- Renders from the pending state, so ticks and values are visible before searching.
- The budget check still applies: short cooldowns are waited out, long blocks return the
  rate-limited preview without a request.
- The footer gained a primary `Search` button; `Open in browser` and `Search wider` stay
  beside it.

Rapid fine-tuning now costs one request per deliberate search instead of one per click.

## 0.24.0 — 2026-12-07 — click fast, search once

Ticking eight stats in two seconds used to cost eight searches. Now:

- Every click updates the checkbox **immediately** (optimistic), and a small spinner
  sits on the row you touched.
- A 400 ms debounce collapses a burst of clicks into **one** search using the final
  selection; a check already running holds the next one until it returns, then runs the
  pending state once.
- Before sending, the renderer reads the remaining search budget. Short waits are
  waited out with a "waiting Ns" line; a long block is not — the main process answers
  with the rate-limited preview (item + filters) without spending a request.
- The main-process limiter remains the authority, so even a buggy UI cannot exceed it.

Result: rapid selection is one request instead of one per click, which is the behaviour
that was tripping the long bans.

## 0.23.0 — 2026-12-07 — rarity is always "any"

A warrant has no trade rarity, so `rarity: normal` matched **zero** listings; the site
only finds them with `Any`. Rarity filtering is gone for rares, magic and normal items:

- Rares/magic/normal: **no rarity filter** — the category (or base type) defines the
  market.
- Uniques: `rarity: unique` is kept, since the name already identifies one.
- The rarity chip and its toggle are removed from the popup.
- This also deletes the "retry without rarity" query, so a check costs one request
  instead of two when the filter would have matched nothing.

## 0.22.0 — 2026-12-07 — mercenary supports actually parse

The raw paste settled it. A warrant prints one **section per skill group**, and the game
spells tiers with a colon:

```
--------
Conductivity
Greater More Duration (Tier: 3)
Lesser Spell Cascade (Tier: 1)
--------
```

Two bugs followed from that:

- `(Tier: 3)` contains a colon, and our line filter treated any colon as metadata
  (`Build:`, `Mercenary Level:`), so **every support line was discarded**. The tier is
  stripped before that check now, and matched against GGG's `… (Tier 3)` spelling.
- Grouping now follows sections: a skill opens a group, the supports under it belong to
  it, and a group resets at each `--------`.

The real Stormhand warrant parses to **6 skills + 13 supports**, each with its tier,
indented under its skill. Audit covers it (6 skills, ≥12 supports, tier preserved).

## 0.21.2 — 2026-12-07 — presence filters and support matching

- Mercenary skills and supports are **presence filters**: they no longer render empty
  min/max boxes full of zeros. The same applies to any numberless mod.
- Supports are listed **flat** rather than hidden behind their skill — clipboard order
  does not reliably show the pairing, and hiding them lost real information. Ticked
  supports are sent exactly as ticked.
- Name matching is more forgiving: leading bullets (`•`, `-`), a trailing `x2`, a
  `Support` suffix and `(Tier N)` anywhere are stripped before lookup.

Still unknown: how a warrant with supports prints them. One raw paste will settle it.

## 0.21.1 — 2026-12-07 — one stat group, permanently

The trade site's "+ Add Stat Filter" panel is a single `and` group; the extra AND / OR /
NOT groups are what tips a query over GGG's complexity line. Sarn already worked that
way — the audit now asserts it:

```js
query.stats.length === 1  &&  query.stats[0].type === 'and'
```

Every filter we add goes into that one group. Complexity can therefore only come from
the number of filters, which the halving fallback from 0.19.1 already handles.

## 0.21.0 — 2026-12-07 — mercenary skill groups

Supports are what separate a 1-divine warrant from a 20-divine one, so they are now
attached to their skill instead of floating loose:

- A skill opens a **link group**; the support gems printed after it belong to that
  group (the trade site calls this a Mercenary Skill Group).
- Supports are **indented under their skill** and only appear once that skill is
  ticked. Ticking a skill and two of its supports is a four-filter query — well under
  GGG's complexity ceiling.
- Supports belonging to an unticked skill are **excluded from the query**, not sent
  silently.
- For warrants, the `normal` rarity chip and the `category` chip are gone — a warrant
  has no trade rarity and its base is always itself.
- The `… buyable now` line shows `—` instead of a blank number while rate limited.

Group inference assumes the clipboard prints a skill followed by its supports; if a
warrant prints them in another order, a raw sample is needed to adjust the parser.

## 0.20.1 — 2026-12-07 — why the bans were long, and the fix

GGG tracks several buckets at once (5/10 s, 15/60 s, 30/300 s, 600/21 600 s). Violating
a small bucket costs ~60 s; violating the big one costs 300 s or 1 800 s. The long bans
came from **my verification scripts**, not from normal use: they imported the HTTP layer
without persisted limiter history, so every script run started with an empty budget and
fired bursts that the app itself would never send.

- The limiter history now loads by default in **every** process that uses the trade
  client, from `%APPDATA%\Sarn\rate-limit.json` — app and scripts share one budget.
- Automatic follow-up queries (base retry, rarity retry, offline retry) are skipped when
  the search budget has less than 2 s of headroom, instead of spending the slot that the
  next user action needs.
- Result: one interaction costs one search (plus a retry only when necessary), which is
  the same shape as Awakened — the worst case becomes its 60 s penalty, not a 30-minute
  one.

## 0.20.0 — 2026-12-07 — inspect an item while rate limited

A rate-limited check used to return a bare error card. The item was parsed and its
mods resolved before the search, so now that work is kept:

- the parsed item and **all stat rows** are shown, with `Not priced · rate-limited`
  underneath and the remaining seconds,
- filters can be ticked and values adjusted while the block runs out — the next press
  searches with them,
- a 429 that slips past the local limiter (search *or* fetch) produces the same
  preview instead of discarding the parse.

## 0.19.1 — 2026-12-07 — surviving GGG's "too complex"

GGG caps query complexity; the trade site itself works around it by grouping each
mercenary skill with its supports ("Mercenary Skill Group"). Sarn now degrades instead
of failing:

- The full filter set is tried first. If GGG answers "too complex", the query is
  halved and retried until it is accepted.
- Skills are kept ahead of supports, so a reduction drops support gems first.
- The header shows a `reduced` chip, and only the filters that actually applied stay
  ticked — no pretending the dropped ones were used.

No API calls were made while building this (the previous block is still running).

## 0.19.0 — 2026-12-07 — mercenary skills as filters

A Mercenary Warrant has no affixes; its skills and support gems are the thing being
bought and sold. Sarn now reads them out of the clipboard and offers them as filter
rows:

```
skill    Flame Wall              mercenary.skill_57450
skill    Flammability           mercenary.skill_40521
skill    Fireball of Impact     mercenary.skill_37821
support  Faster Casting (Tier 2)  mercenary.support_38851
```

- Rows match GGG's `mercenary.skill_*` / `mercenary.support_*` stats by printed name,
  including `… Support` and `(Tier N)` spellings.
- Nothing is sent automatically — that is what makes other tools answer "search is too
  complex". Tick one or two skills and the search narrows: two skills took the warrant
  market from 10,000+ to **2,412** (measured live before the rate limit).
- Warrants also skip the affix pipeline entirely, since they have none.

Note: I burned GGG's limit again verifying this, so the final live pass on the support
rows is pending — the parsing and query construction are covered offline.

## 0.18.1 — 2026-12-07 — mercenary warrants, and why "too complex" happens

**The zero was ours.** Mercenary Warrants carry no trade rarity at all, so the
`rarity: normal` filter we send for normal items excluded every listing. A search now
retries once without the rarity filter when the filtered query is empty, and the
`any rarity` chip reflects it. Live: 10,000+ warrants, 10 cheapest fetched, `Reva
Scrule · Flamehand · Mercenary Lv 68` in the header.

**"Search is too complex"** is the other tools ANDing every mercenary skill as its own
stat filter — a warrant prints six skills, and each one becomes a separate stat.
Sarn does not do that: the warrant's skill lines are not sent as filters, so the query
stays simple and returns the market instead of an error.

## 0.18.0 — 2026-12-07 — the item is the base type, not the affixed name

A rare's or magic's name is generated; the base type is what the market is for.

- **Rares and magic**: the header title is the base type (`Somatic Wand`) and the
  subtitle is the item class plus flags (`Wands · ilvl 80`). The random name is not
  shown at all.
- **Uniques**: unchanged — the unique name is the item, base type stays as subtitle.
- Search was already by base/category for these rarities; this is the display catching
  up with it.

## 0.17.6 — 2026-12-07 — magic names where the base is first

`Somatic Wand of Success` failed with `unsupported-base`. Not the socketed gems — magic
names put the base wherever the affixes leave it:

```
Flaring Ezomyte Dagger     base at the end   (prefix present)
Somatic Wand of Success    base at the start (suffix only)
```

The resolver only tried suffixes, so it sent `type: "Wand of Success"` and GGG answered
"unknown item base type". It now matches the **longest contiguous run of words** that
is a known base, and if an exact-base search is rejected anyway, the check retries the
category instead of failing.

Live: the wand resolves to `Somatic Wand`, 6 listings, no error. Audit gained a
regression for this name shape.

## 0.17.5 — 2026-12-07 — the lens follows the panel by event, not by call site

- The lens is kept in sync through the companion window's own `show` / `hide` events,
  so **every** path (X, Esc, IPC, hotkey, second instance) hides it while the panel is
  open and restores it when the panel closes.
- The smoke test asserts both states and fails if the lens stays visible over the panel
  or does not come back: `lensHiddenWithPanel`, `lensRestored` in `report.json`.

## 0.17.4 — 2026-12-07 — lens restored on any hide path

- The generic `sarn:window:hide` IPC went through `win.hide()` directly, bypassing the
  companion hide path that restores the lens. It now routes through `hideCompanion()`.

## 0.17.3 — 2026-12-07 — hotkey trace, popup above the game, lens tidy-up

- **Price popup and lens are back to the `screen-saver` topmost level.** The lower
  level left the popup behind a borderless fullscreen game, which reads exactly like
  "Alt+D does nothing". The companion keeps the default level.
- **The lens hides while the companion panel is open** and comes back when the panel
  closes, so it no longer floats over the Start menu / whatever is behind the panel.
- **`hotkey-debug.log`** records every accelerator registration (ok/fail), each
  price-check firing, and whether the window was shown and visible. That separates
  "never registered" from "fired but invisible".

## 0.17.2 — 2026-12-07 — opaque windows

Transparency is the part of an overlay that leans hardest on DWM and the GPU
compositor, and the price/companion windows do not need it: their content is already
a solid dark panel.

- Price and companion windows are now **opaque** (`transparent: false`,
  `backgroundColor: #07080a`). Same look, no per-pixel alpha, no layered-window path.
- Only the 56×56 lens stays transparent — it has to be, to be round.
- The page body paints `--bg` explicitly so nothing depends on window transparency.

If the blinking persists with the lens visible, the next test is hiding the lens
(click-through/visibility hotkey) to isolate it.

## 0.17.1 — 2026-12-07 — display stability work

Both monitors blinking off for a second is not a normal app bug, so it was measured
first: Windows' System log shows **no display driver reset** (no 4101 / nvlddmkm
events) in the surrounding hours. That points at compositing or the OS rearranging
displays, not a driver crash.

- **Hardware acceleration disabled.** Transparent always-on-top windows plus D3D swap
  chains are the classic way to make a fullscreen game flip display modes; Sarn has no
  GPU-heavy content.
- **Always-on-top level lowered** from `screen-saver` to the default floating level —
  the highest level can push a fullscreen-exclusive game out of its mode.
- **No resize on every hotkey.** The popup resizes only when the target size actually
  changes, instead of rebuilding its surface each press.
- **`display-debug.log`** records display-metrics-changed / display-added/removed with
  timestamps, so the next blink can be compared against OS events.

## 0.17.0 — 2026-12-07 — quieter popup, min/max, icons

- **Important stats are ticked automatically** on a rare: up to four, scored by family
  (life / resistances / attack speed, then damage and crit) and roll quality. That is
  one search instead of one per manual tick.
- **No double-open flash**: the window is positioned, given the item, and only shown
  after the renderer reports its first paint.
- **Item card header removed** — the "Your item" eyebrow and its row of labels are
  gone. The functional toggles (rarity, category, fractured, corrupted) moved into the
  stat-filters header.
- **MIN/MAX fields** per enabled stat, like the trade site: min defaults to the affix
  floor, max is empty (no ceiling).
- The "Nothing ticked" line is replaced by the result count in green
  (`4,107 buyable now`), with `· cached` when served from memory.
- **Listing details work again**: fetched mods are objects with `description`, not
  strings, so the expanded card was always empty. Fixed.
- **Currency icons** instead of text, using the same images the trade site uses
  (`web.poecdn.com`, from GGG's static data, cached a day). CSP allows that host.

## 0.16.0 — 2026-12-07 — no more blank-window refresh

Ticking a stat or dragging a slider used to replace the whole popup with a loading
card. Now the refresh happens behind the existing result:

- the item card, filters and listings stay on screen,
- a small spinner appears at the end of the row being changed (or in the header for
  rarity / base / fractured / corrupted toggles),
- only the numbers and the listing list are swapped when the response arrives.

A fresh item from the hotkey still gets the normal full loading state, because there
is nothing to keep on screen yet.

## 0.15.1 — 2026-12-07 — copy before show, and the Foulborn count confirmed

**Regression fixed.** Showing the popup before synthesising Ctrl+C (added in 0.11.2)
pulled focus off the game for a moment, so the copy silently failed on some items.
The order is back to copy → show.

- Three copy attempts: fast key-tap, explicit Ctrl-hold/C-press with gaps, fast tap
  again. The log records which method worked (`method` field).
- Live check of the Foulborn Berek's Respite: **1,142** under
  Instant Buyout and In Person — the trade site showed 1,144 for the same query, the
  difference being two listings of market drift. The earlier 5,684 was the same ring
  without the Foulborn flag.

## 0.15.0 — 2026-12-07 — dismiss the popup by clicking away

The popup is shown without focus so the game keeps keyboard focus — which also means
it never received a blur when clicking back into the game. It now watches the global
mouse: any click outside its rectangle hides it, and a click inside does not.

Settings → Price check → **Hide when you click away** (on by default). Turn it off and
the popup stays until you press X.

## 0.14.1 — 2026-12-07 — unique mods are not implicits

Without advanced mod headers, every mod in the first block was marked implicit. For
uniques that is wrong: only the **first line** is the base implicit, and the unique's
own modifiers are explicit. Berek's Respite's mods were being resolved to
`implicit.stat_…` ids the trade site does not list for it, so the Foulborn ring's
stats matched nothing.

Examples after the fix:

```
Berek's Respite   implicit.res  + explicit.stat_3964634628  Adds # to # Fire Damage to Spells and Attacks
                  explicit.stat_2638352064  When you Kill an Ignited Enemy …
Storm Prison      implicit.stat_3336890334  Adds # to # Lightning Damage (Local)
                  explicit.stat_2101383955  Damage Penetrates #% Elemental Resistances
```

## 0.14.0 — 2026-12-07 — one trade status, and the Foulborn answer

The site's 1,144 "matched" was not a hidden status filter: its panel had
**Foulborn: Yes**, because the item was a Foulborn Berek's Respite. Different query,
different number.

- Sarn now always searches `status: available` — **Instant Buyout and In Person**.
  `any` and the online-only modes are gone: no toggle, no fallback, no exceptions.
  Offline sellers trade through Faustus, so those modes are obsolete.
- Normal uniques send `foulborn_item: false` (variant items send `true`), matching the
  site's filter and keeping the two markets apart.
- The status chip is now a static label; the footer reads "buyable now".

## 0.13.0 — 2026-12-07 — trade status follows the site's own options

GGG's trade status list, in site order:

```
available     Instant Buyout and In Person   ← new default
securable     Instant Buyout
online        In Person (Online)
onlineleague  In Person (Online in League)
any           Any
```

- Sarn now sends `status.option: 'available'` by default instead of `online`.
- The chip cycles available → in person → any, and the footer reads "buyable now"
  versus "listed" for `any`.
- Fallback to `any` still happens only when the chosen status returns nothing.

Note: instant-buyout listings are numerous, so counts frequently hit GGG's 10,000
display cap ("10,000+"). Switch the chip to **in person** for a precise count
(quiver: 258 with default stats).

## 0.12.1 — 2026-12-07 — valuable stats preselected

Awakened checks every stat the item actually has (its panel lists all possible stats
for the base). Sarn lists only present mods, and now preselects the ones that matter:

- **Rares**: up to two affixes, scored by family (life / resistances / attack speed
  1.0, added & increased damage 0.8, attributes & defences 0.5, leech/stun 0.3)
  multiplied by roll quality inside the affix band.
- **Uniques and magic**: nothing preselected — a unique is identified by its name and
  a magic base by its base type, and a single roll would collapse either market.

Measured: rare quiver 2,163 (category) → **256** with total attack speed + total
elemental resistance on. Everything stays toggleable, and clearing all rows returns
to the category market.

## 0.12.0 — 2026-12-07 — local stats and average rolls

Two bugs made a corrupted wand's implicit return zero on the trade site while the
same filter found a listing there.

**Local vs global stats.** Equipment mods are local: `Adds # to # Lightning Damage`
on a wand is the weapon's own damage pool, indexed as `(Local)` with a different id
(93 stats have such a twin). Equipment items now prefer the local variant; quivers
deliberately do not, because their mods describe your bow attacks.

**Multi-value rolls use the average.** `Adds 4 to 73 Lightning Damage` was filtered
with `min: 73` (the high number); the trade site compares the average, so the correct
value is 38. This also fixes `Adds 6 to 9 Physical Damage` (now 7, matching the site).

Verified live: the wand's implicit filter returns 1 listing, exactly what the site
shows.

## 0.11.3 — 2026-12-07 — stuck "copying" fix

- The pending state set `tradeStatus = 'loading'`, and `priceCheck()` refuses to run
  while loading — so the real check never started and the popup sat on "copying the
  hovered item…". The state is cleared before the check now.
- A hung copy (hook problem) resolves as a failure after 4 s instead of leaving the
  popup spinning indefinitely.

## 0.11.2 — 2026-12-07 — auto-copy reliability, instant popup

The copy log showed successes and failures interleaved in the same minute, so the
mechanism was fine and the timing was not: with an `Alt+D` hotkey the Alt key is
often still down when the synthetic Ctrl+C fires, and the game then sees Ctrl+Alt+C.

- The retry now waits for Alt to be released (max 500 ms) before trying again. The
  first attempt stays instant, so the fast path is unchanged.
- The popup opens immediately in a "copying the hovered item" state instead of
  appearing ~2 s late on failure.

## 0.11.1 — 2026-12-07 — market flags are opt-in toggles

Fractured and corrupted copies are no longer excluded by default. A price check
shows the whole market; the flags appear as toggles only when the item carries them:

- `fractured only` — switches to the fractured sub-market (dagger: 63 → 29).
- `corrupted only` / `twice corrupted only` — same for corruption (Storm Prison:
  99 → 11).

Counts are back to the real market (quiver 2,163 instead of 1,966).

## 0.11.0 — 2026-12-07 — corrupted tiers, magic bases, live verification

**Twice-corrupted is its own market.** `Twice Corrupted` sets `corrupted: true` and
`twice_corrupted: true`; a corrupted item filters `corrupted: true`; anything else
filters `corrupted: false`, so a double-corrupted unique never compares against a
clean one. The popup shows a `twice corrupted` chip.

**Implicit blocks without advanced descriptions.** For uniques printed without
`{ … Modifier }` headers, the first mod block after Item Level is the implicit group,
so base implicits stay separate from the unique's own mods.

**Live verification** (`scripts/verify-live.mjs`, paced):

| item | online | first price |
| --- | --- | --- |
| Storm Prison (twice corrupted) | 11 | 1 chaos |
| The Three Dragons | 180 | 5 alch |
| Foulborn Great Old One's Ward | 22 | 5 chaos |
| The Unblinking Eye (offline fallback) | 96 | 10 chaos |
| Flaring Ezomyte Dagger (fractured) | 28 | 10 chaos |
| Onslaught Brand (rare quiver) | 1,966 | 1 alch |

## 0.10.1 — 2026-12-07 — magic base resolution

- Magic items (`Flaring Ezomyte Dagger`) print a class-ish line (`Rune Dagger`) that is
  not a base type. The base is resolved from GGG's item index (24 h cache) by longest
  known suffix, and magic items default to an exact-base search.
- `Fractured Item` sets the fractured flag even when no mod header says so.
- Audit grew a fixture check for the resolver (accepts `Ezomyte Dagger`, rejects
  `Rune Dagger`).

## 0.10.0 — 2026-12-07 — fractured market, exact base, implicit grouping

**Fractured items are their own market.** A 170% physical wand is chaos; the same
roll fractured is divines. The parser now recognises `{ Fractured Prefix/Suffix
Modifier … }` and the query carries `misc_filters.filters.fractured_item` — `true`
for fractured items, `false` for everything else, so the two markets never mix. The
popup shows a `fractured` chip and marks the fractured rows.

**Exact base toggle.** A chip switches the search between the whole category and the
item's exact base type (Sharktooth Arrow Quiver) — the base-type search other tools
have.

**Implicit mods are grouped.** They render at the top with an `implicit` badge and a
hairline divider before the explicit affixes; rows also carry `fractured` and `Σ`
(pseudo) badges.

**White items work.** Normal-rarity items (no mods) now parse and search by base
type or category instead of being rejected with `no-mods`.

**Safety net.** If GGG rejects a misc filter, the search retries without it instead
of failing the check.

**Audit.** `scripts/audit-items.mjs` parses and builds queries for all 1,572 uniques
and 4,152 base types from GGG's item data, plus five fixture regressions.

## 0.9.9 — 2026-12-07 — bulk item audit

**Uniques query name + base type.** The audit found 77 unique names that exist on
several bases (`Precursor's Emblem` on five rings); a name-only search mixes their
markets. Falls back to name-only when the pairing has no listings.

**Bulk audit script.** Every unique and base type from GGG's item data is parsed and
turned into a query, with no search budget spent.

## 0.9.8 — 2026-12-07 — unique variants

- `Foulborn` / `Vestigial` prefixes are stripped from unique names (they are not part
  of the trade name) and sent as `foulborn_item` / `vestigial` flags, with a fallback
  if GGG rejects the flag.
- Uniques with no online listings retry with offline sellers included.

## 0.9.0 — 2026-12-07 — unfiltered default, opt-in stats

Recall was still wrong: six stats at *any* threshold (even each affix's band floor)
returned 0 quivers, while Awakened showed 2,392. Those 2,392 are the category market,
not a filtered one. The default is now honest about that.

**Changed**

- A price check starts with **no stat filters**: the category market for rares/magics
  (or the unique by name). Test quiver: **2,239 online** instead of 0–159.
- Stat rows are **opt-in**. Ticking one adds it with the threshold set to that affix's
  **band floor** — "this tier and better", never worse than what you rolled.
  Life → 1,302 · life + attack speed → 293.
- Every row has a **slider and a number field** (type any value), so narrowing is
  deliberate instead of automatic.
- Removed the automatic relaxed retry; there is nothing to relax when nothing is
  filtered.
- Rows show a `Σ` badge when they are pseudo aggregates.

**Fixed**

- Multi-range parsing (`Adds 6(5-6) to 9(9-10)`) and bounds now cover every rolled
  range.

## 0.8.0 — 2026-12-07 — category search, pseudo totals, relaxed fallback

The quiver test exposed the real reason other tools find hundreds where we found one.

**Changed**

- Rares and magics search by trade **category** (`armour.quiver`) instead of exact
  base type. On the test quiver: 2,241 rare quivers online vs 121 of that base.
- Aggregatable mods search **pseudo totals** (`+# total maximum Life`,
  `+#% total Attack Speed`, `+#% total Elemental Resistance`) instead of raw local
  rolls — the same filters Awakened shows as "PSEUDO".
- When the strict search returns nothing, one **relaxed retry** runs with the pseudo
  aggregates only (skipped rows show unchecked, item card shows a `relaxed` chip).
  On the test quiver: 0 → **159 online**.
- A rare/magic item's **implicit** filter is off by default: it is a property of the
  base and identical on every copy.
- Any manual filter change disables automatic relaxation, so results always reflect
  the selection.

**Fixed**

- Dual-range mods ("Adds 6(5-6) to 9(9-10) Physical Damage") kept the second range in
  the stat text, breaking exact matching and slider bounds. All ranges are stripped.
- Multi-value rolls use the average (6–9 → 8), not the maximum.

## 0.7.0 — 2026-12-07 — popup layout

- Popup is 460×840, fitted to the display; item, affixes and ten listings visible,
  body scrolls for more.
- "Open in browser" moved to a small pinned footer button; "Search wider" sits beside
  it only when the result is empty.
- Magic items no longer use their affixed name as the trade base type.
- Last query written to `%APPDATA%\Sarn\cache\last-query.json` for diagnosis.

## 0.6.3 — 2026-12-07 — calmer limits indicator

- "IP limits only" is informational, not a red error toast; only an actually rejected
  session is flagged. The line sits in its own panel instead of overflowing the card.

## 0.6.4 — 2026-12-07 — auto-copy reliability

- Input hook starts at boot; one automatic retry when nothing is copied; the Alt-key
  wait removed (Awakened does not need it either).
- `%APPDATA%\Sarn\copy-debug.log` records attempt count and timing, never clipboard text.

## 0.6.2 — 2026-12-07 — formats from real items

Tested against four real clipboard samples (unique belt, life flask, currency, Viscera).

**Fixed**

- In advanced mode only labelled lines are mods. Flavour text ("In battle, virtue
  matters not."), parenthetical explanations and flask descriptions are no longer
  parsed as unknown mods.
- Label type is honoured: `{ Implicit Modifier … }` resolves against implicit stats,
  `{ Master Crafted … }` as crafted. The belt's `+34 to Strength` now matches
  `implicit.stat_4080418644`, not the explicit one.
- Mods marked `— Unscalable Value` (e.g. "Enemies within 2.5 metres are Intimidated")
  are excluded from filters instead of being searched for.
- Reversed ranges such as `4(5-4)%` are normalised before becoming slider bounds.
- Without advanced descriptions, sentence-like lines (no digits, no sign) are skipped so
  a flask's "Right click to drink…" never becomes a mod.
- Uniques print no `(Tier: n)`, so their rows correctly show no tier badge.

**Verified live**

- Belt of the Deceiver: all five filterable mods resolve exactly; 17 listings at
  5–6 chaos.
- Greater Life Flask: parses with zero mods and is priced by base type.

## 0.6.1 — 2026-12-07 — real clipboard format, hybrid mods

**Corrected from a real clipboard sample**

- The affix label comes **before** its mod line, and one label can cover **two** stat
  lines (hybrid affixes: life + energy shield, armour + energy shield). The 0.6.0 guess
  (label after the mod) attached tiers to the wrong stats; now a label stays in force
  until the next one.
- Verified on the sample: 8 stat lines → correct tiers (Fecund T4, Monk's T4 ×2,
  Beatified T4 ×2, of the Magma T2, of the Titan T2, of Craft Rank 3).

**Added**

- Duplicate trade-stat deduplication: two life mods (+137, +22) collapse to one filter
  with the stronger roll, because the trade API cannot take the same stat id twice.
- Widening ladder now ends at the **base market** (122 listings for the sample base), so
  a one-of-a-kind item still shows what the base sells for.

**Fixed**

- Request history is persisted, not just 429 blocks. Restarting the app no longer forgets
  the open rate-limit windows — which is exactly how a fresh process could previously
  walk into a lockout.

## 0.6.0 — 2026-12-07 — advanced mod descriptions

**Added**

- Parser understands PoE's **advanced mod descriptions**: `+49(43-50) to Strength`
  plus `{ Prefix Modifier "of the Titan" (Tier: 2) — Attribute }`. The affix's real
  range becomes the slider's track, and the tier is shown as `T2`.
- Hotkey **rebinding**: Settings → Hotkeys → Change, press the combo. Conflicts are
  reported immediately (Alt+D is taken on this machine).

**Changed**

- Sliders are bounded by the affix range, not a guessed ±25%. The slider value is the
  minimum accepted roll; your own roll is what the label shows.
- "Search wider" drops the least significant mod instead of changing a margin that is
  ignored when ranges exist.
- Removed the explanatory paragraphs and the Re-check button from the popup; only the
  match count remains.
- Auto-copy failure is now its own message ("Nothing was copied") instead of an empty
  clipboard error.

**Fixed**

- GGG's "Unknown item base type" reply (quest/utility items without a trade category)
  is mapped to a plain "no trade category for this item type" message.
- Advanced-description header lines are no longer parsed as unknown mods.

## 0.5.0 — 2026-12-07 — one-key price check, stat sliders

**Added**

- **Auto-copy on hotkey**: `Alt+D` synthesises one Ctrl+C (uiohook-napi), polls the
  clipboard for item text, then opens the popup. Previous clipboard contents are restored
  afterwards. Only fires when the game has focus; toggleable in Settings.
- **Per-stat sliders**: every resolved mod gets an enable checkbox, a range slider for the
  minimum accepted value, and its current value. Releasing the slider runs one search.
- Uniques are now filtered by their rolls too (previously name-only), so a Belt of the
  Deceiver can be checked "at least as good as mine" — verified live: 106 listings.
- Settings card for price-check behaviour (auto-copy, restore clipboard).

**Fixed**

- Packaging failed on the new native dependency: electron-builder tried to rebuild
  `uiohook-napi` with node-gyp (no Visual Studio on this machine). It is an N-API module
  with prebuilt binaries, so `npmRebuild: false` + `asarUnpack: ["**/*.node"]` is correct.
  Verified: the packaged app reports `inputAvailable: true` and runs its full smoke pass.
- Clipboard text often omits the leading `+` ("37 to maximum Life" vs "+# to maximum
  Life"); resolution now tries both sign variants before falling back to fuzzy matching.
  All four mods on the test unique now resolve exactly.
- The price popup had no SVG sprite, so every icon in it (checkmarks, external link,
  widen) rendered blank.

## 0.4.1 — 2026-12-07 — result cache, and a correction

**Corrected**

- Earlier documentation claimed Awakened PoE Trade uses a `POESESSID` for account limits.
  Its source says otherwise: **zero** occurrences of `POESESSID` in
  `SnosMe/awakened-poe-trade`. It uses sliding-window limiters rebuilt from response
  headers, a queue, and a five-minute cache. `Documentation/TRADE-API.md` now records what
  was actually found.
- The session feature stays, but as an optional extra for heavy users — not the standard
  path, and no longer described as "what Awakened does".

**Added**

- TTL cache for trade responses (`src/main/trade/cache.js`): search results keyed by league
  + query body, fetch results keyed by id set, both 300 s. A cache hit never reaches the
  rate limiter or the network. Verified live: second check 58 ms with `cached: true`.
- `npm run cache:test` — 6 cases (expiry, per-entry TTL, eviction, key equality).

## 0.4.0 — 2026-12-07 — optional account session

**Added**

- `POESESSID` support: paste it in Settings → Trade session. Requests then carry the
  cookie to pathofexile.com only, and GGG applies account-scoped limits.
- Session storage module (`trade/session.js`): DPAPI via Electron `safeStorage` (async
  API — the sync one is deprecated in Electron 45), 0600 file, no plaintext on disk,
  in-memory only after startup, one-click removal, 16–128 alphanumeric validation.
- Limiter now models scopes: one bucket per `(policy, scope)`, each request counted
  against every scope, wait computed from the strictest. Handles `Ip,Account` headers.
- Smoke harness saves and clears a dummy session through the real UI and asserts the
  round trip.

**Security**

- Cookie is attached only when the request host is `www.pathofexile.com`; never logged.
- Nothing is stored in `settings.json`.

## 0.3.2 — 2026-12-07 — one search per check

**Changed**

- Price check makes **exactly one search + one fetch**. The automatic relaxation ladder
  (up to three searches per hover) was burning GGG's 30-per-5-minutes bucket three
  times too fast.
- Widening is now an explicit **"Search wider"** button: one more search at a 70% margin,
  then one more that drops the last mod. Filter chips also cost exactly one search.
- The summary explains the trade-off instead of silently retrying.

**Documented**

- Full budget math in `Documentation/TRADE-API.md`: the 5-minute bucket is the real
  ceiling (≈6 searches/minute sustained), and why Awakened PoE Trade can search more —
  account-scoped limits via `POESESSID`, plus one search per item.
- Sarn does not store a `POESESSID`; if that ever changes it must be opt-in and encrypted
  with Electron `safeStorage`.

## 0.3.1 — 2026-12-07 — real rate limiting, live price check verified

**Added**

- `RateLimiter` (`src/main/trade/limiter.js`): sliding-window accounting against GGG's
  published buckets, corrected from response headers on every call, with a politeness
  floor, hard blocks from `x-rate-limit-ip-state` / 429, and block persistence to
  `%APPDATA%\Sarn\rate-limit.json`.
- `npm run rate:test` — 11 unit tests with a simulated clock (window drain, the
  15-per-60s bucket, floors, 429 blocks, restart persistence, policy isolation).
- Price check refuses to start when the next legal search is more than 5 s away, and
  the ladder stops rather than waiting out a long bucket.

**Changed**

- HTTP transport: `net.request` inside Electron, Node `https` in scripts. Global
  `fetch` in the Electron main process stalled on JSON POSTs even though identical
  requests succeed from a bare Electron app and from Node.
- Smoke harness waits a fixed interval for the price check instead of polling the
  renderer — polling with `executeJavaScript` while an IPC invoke is pending can
  starve the reply and masquerade as a hung request.

**Fixed**

- `clipboard.readText()` returns a Promise in Electron 45; the app was parsing
  `[object Promise]` and reporting "empty clipboard". Both shapes are handled now.

**Verified live**

- Real price check through the running app: Tabula Rasa, 233 listings online, 10
  fetched, expanded item card with rolls. See `Documentation/media/price-live.png`.

## 0.3.0 — 2026-12-07 — lens / companion / price popup

**Added**

- Three-window model: an always-visible 56×56 lens, a hidden companion panel, and a price
  popup that only exists while you are pricing an item.
- Lens: clickable centre, draggable 5 px rim, `focusable: false` so it does not steal
  keyboard focus from the game, position persisted per display.
- Companion position and size persisted; restored on the display it was left on, clamped
  back on screen if that monitor is gone.
- Price popup positioned beside the cursor, flipped when it would leave the screen; closes
  on blur or `Esc`.
- `version.json` manifest at the repo root, `.github/workflows/release.yml` (tag → portable
  + NSIS → GitHub release), `npm run dist`, electron-builder configuration with stable
  artifact names.
- `Documentation/UPDATES.md`: how data updates and binary notifications differ.

**Changed**

- The price view is no longer a rail tab in the companion; it is a popup. The rail is now
  Companion + Settings.
- Hotkey labels: `Ctrl+Shift+H` toggles the companion (the panel starts hidden).
- The smoke harness drives all three windows and names the failing selector instead of
  throwing an opaque "script failed to execute".

**Fixed**

- `summaryHtml` referenced `ctx` out of scope in the popup, which broke the first price
  render (caught by the smoke harness, not by reading the code).
- Smoke harness captured windows before they were visible; the lens now reveals itself on
  `ready-to-show` with a timer fallback.
- Packaged build failed its own smoke run: `test/fixtures/` was excluded from the asar, so
  the mock price response was missing. Fixtures are now shipped with the build.
- First `npm run dist` produced an asar whose `package.json` was a truncated mix of two
  files: a background `npm install` was rewriting `package.json` while electron-builder
  read it. Rebuilt clean; lesson recorded in `Memory/KNOWN_ISSUES.md`.

## 0.2.0 — 2026-12-07 — price checker (PoE 1)

**Added**

- Clipboard item parser for the PoE 1 text format: item class, rarity, name, base
  type, ilvl, quality, sockets, corruption, and mods split by type
  (implicit / explicit / crafted / enchant / fractured).
- Trade stat index built from `/api/trade/data/stats`, cached in
  `%APPDATA%\Sarn\cache\`, exact-match first, token-overlap fuzzy fallback, with a
  per-mod confidence shown in the UI.
- Query builder: AND stats at a 10% margin, base type + rarity, online only,
  price ascending. Uniques search by name.
- Bounded relaxation ladder (10% → 30% → drop last mod) because a perfect rare
  frequently matches nothing at a strict margin.
- Rate-aware HTTP client: serialised requests, minimum gaps, parses
  `x-rate-limit-ip` / state, waits for the reported cooldown, surfaces 429 with
  its `Retry-After`.
- Price view: your item summary, stat filter chips (used / dropped / off,
  click to re-run), listing rows that expand into full item cards with per-mod
  deltas against your item, and "Open in browser" to the exact search.
- `--smoke` renders a captured API response instead of calling GGG, so the whole
  results UI is verifiable without touching the rate limit.

**Changed**

- Settings gained `trade.league` (auto-resolved to the current challenge league).
- `compareMods` is defensive about non-array / non-string mod entries.

**Verified**

- Live: leagues, stats (18,680 entries), search and fetch all return valid data.
- Live: all six mods on the test item resolved to the correct stat ids.
- Live: query accepted, totals returned (0 at strict margin, 1 at relaxed) —
  which is what produced the ladder.
- Offline: full results UI rendered from a captured response, 420×780, no errors.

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
