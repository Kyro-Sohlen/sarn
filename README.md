# Sarn

**Campaign companion & price lens for Path of Exile 1 & 2.** A frameless, always-on-top
overlay built from three small windows instead of one big one — so the part you always
need is always there, and the part you only need for a second gets out of the way.

**Repo:** https://github.com/Kyro-Sohlen/sarn · **Licence:** GPL-3.0

**Feature specification:** [docs/FEATURES.md](docs/FEATURES.md) — the authoritative list of what Sarn does and does not do.

<p align="center">
  <img src="Documentation/media/icon.png" width="56" alt="Sarn lens">
</p>

## The windows

| Window | When | Size | Behaviour |
| --- | --- | --- | --- |
| **Lens** | while Path of Exile is focused | 56×56 | Never hides while the game is focused. Press and drag the S to move it anywhere (position is remembered); a click without movement opens the companion. Alt-tab away and the lens hides; the tray icon remains. Opacity slider in Settings. |
| **Tray** | always | — | Tray icon with **Open Sarn** and **Exit Sarn**; tooltip distinguishes focused / running / not running. |
| **Companion** | on demand | 420×780 | Current area/act, campaign guidance, notes, regex and settings. Hidden until you click the lens or press `Ctrl+Shift+H`. Remembers its position and size. |
| **Price check** | on `Alt+Q` | 460 wide, fits content | First open appears at the cursor; afterwards it remembers its position. Shows filters, summary and listings. Closes when you click away or press `Esc`. |
| **Screen check** | on `Alt+S` | same popup | Opens the Windows snipping overlay; drag a box around a tooltip the game will not copy (glass cases, previews) and only that image is OCR'd. |
| **Regex palette** | on `Alt+G` | 300×390 | Small list of saved regex names. Click one to copy it and paste it into the game's focused search field. |

Every window position is stored per user in `%APPDATA%\Sarn\settings.json`.

## Updates

Installed builds check the GitHub releases feed on startup. **Settings → Updates** shows
whether a newer version exists, downloads it in the background, and offers
**Restart & update** when it is ready.

## Current architecture (0.80.52)

- **Two completely separate databases:** `data/poe1/db/sarn-poe1.sqlite` and
  `data/poe2/db/sarn-poe2.sqlite`, each with its own engine key, caches and catalogs.
- **One shared UI and layout** for both games. The visual modifier palette follows PoE2:
  explicit/implicit/unique blue, rune/corruption cyan, crafted/enchant violet, fractured
  brown, corrupted labels red.
- GGG game data is authoritative for bases, modifiers, gems and stats. Unique identity
  also comes from the client; unique → modifier layouts are **unresolved** and are not
  filled from POB or from a partial trade sample. Game IDs are preserved. PoE1 ordinary
  modifiers and unique definitions are the remaining transitional POB imports.
- Game-specific mechanics are gated: PoE1 socket counts never imply corruption, PoE1
  corruption implicits resolve as implicits, PoE2 corruption enhancements as enchants.
- Full contract: [docs/game-data.md](docs/game-data.md),
  [docs/item-coverage.md](docs/item-coverage.md), [docs/matrix-database.md](docs/matrix-database.md).

## Status: 0.79.38

- Lens, companion and price popup as separate always-on-top windows, positions persisted
  per display. **The lens only shows while a PoE client is running**; drag the S itself to
  move it (position remembered), click it to open the panel, opacity slider in Settings.
  A tray icon provides **Open Sarn** / **Exit Sarn** when the lens is hidden.
- Companion: zone progress from `Client.txt` (manual refresh only), quest checklist,
  build notes, settings. Opens **without taking focus** from the game; clicking in the
  game closes it again unless *Close when clicking away* is switched off.
- Price check: hover an item, press `Alt+Q`. Sarn sends the game's own copy shortcut, reads
  the clipboard once, searches, and returns the cheapest listings as expandable item cards
  with per-mod deltas against your item.
- Screen check: press `Alt+S` and drag a box around a tooltip that cannot be copied
  (glass-case previews). Only the selected image is OCR'd; `Alt+Q` stays the exact path.
- **The popup opens with one general search, then charges nothing for fine-tuning.** Stat
  rows are ticked immediately; the `Search` button (or `Enter`) runs the single query that
  matches your selection. Rapid clicking cannot spend requests — a burst becomes one
  search, and the remaining budget is checked before sending.
- Default ticks follow the base: weapons tick damage, attack speed and crit (or spell
  damage, cast speed and gem levels for caster bases), armour life/res/suppression/
  movement speed, quivers attack speed/added physical/res, jewels crit multi/life,
  flasks effect/charge recovery. `Damage over Time Multiplier` is included on bases
  that can roll it (weapons, quivers, jewellery, jewels). You can override any of them
  before searching.
- Every stat has **min/max** fields. Property range sliders were removed for a cleaner
  window; mercenary warrants list their **skills and support gems** as selectable presence
  filters, grouped by skill.
- **Viscera** are matched by slot (head/arm/body/leg), with the implicit roll ticked by
  default; **gems** are priced by name, exact level, quality and corruption; **maps** by category,
  tier, blight flags and name/type; **blueprints** by revealed wings/escape routes/reward rooms and
  job requirements; **cluster jewels** with a dedicated pipeline (passive count archetypes,
  small-passive option enchant, notables, iLvl 84 effect bases, Voices count); **currency, oils,
  fossils, essences, catalysts and cards** by poe.ninja's trade-weighted average (live bulk
  offers as fallback).
- **League dropdown** in the header: switch the search to any PC league in one click; the
  choice is remembered. The list is de-duplicated across GGG's platform realms.
- Rares and magic items search by base/category with **no rarity filter** (some items,
  like warrants, have no trade rarity at all); uniques search by name with `unique`.
- Unique cards show the **Kingsmarch disenchant (Thaumaturgic Dust)** estimate using the
  PoEDB value table and formula. Item level 84 is assumed when the tooltip does not print one;
  the card says so.
- **Manual fallback** when nothing is copied: one compact search for uniques,
  equipment bases, gems and currency, growing with its content. Gem choices come
  from game data, including Vaal and transfigured names; maps/tablets still use
  their dedicated path.
- **Cluster jewels** use `enchant.stat_3086156145` for passives, the exact option ID for the
  small-passive grant, `explicit.stat_*` for each notable, and `iLvl >= 84` for 12/6/3-passive
  effect bases. Cluster passives are exact: Large 8 = 8..8, 9 = 9..9, 12 = 12..12;
  Medium 4/5 = 4..5; Small 2 = 2..2; Voices pins its “grant nothing” count.
- **Overlay troubleshooting:** Path of Exile must run in **Windowed** or **Windowed Fullscreen**.
  An exclusive-fullscreen game can cover Sarn's windows and flash the displays black when focus
  changes; Sarn cannot draw over that mode.
- **Affix filters** use numeric **min** and **MAX** boxes (Awakened-style). Min is
  prefilled with a relaxed floor, MAX is empty by default and means unlimited, so
  better/higher-tier items are never hidden by a default ceiling.
- **Open in browser** lands on the exact search on the official trade site.
- Item and currency icons are **downloaded once** into `%APPDATA%\Sarn\cache\icons` and
  served locally, so the UI does not depend on the CDN (refreshed monthly).
- Requests are paced by a sliding-window limiter that tracks GGG's published buckets
  (5/10s, 15/60s, 30/300s for search; 12/4s for fetch) and remembers a 429 block across
  restarts, so the tool does not get you rate limited. `npm run rate:test` proves it.
- **Optional trade session**: paste your `POESESSID` in Settings and GGG applies your
  account's trade limits instead of the shared per-IP bucket. Encrypted with Windows
  DPAPI, stored only in your profile, sent only to pathofexile.com, removable in one click.
  **Not required** — like Awakened, normal use fits inside the IP limits; the limiter and a
  5-minute result cache keep you out of trouble.
- Search and fetch results are cached for 5 minutes, so re-checking the same item makes no
  requests at all (second check: 58 ms, `cached: true`).
- `npm run smoke` boots the real app, drives all three windows, captures screenshots, and
  exits non-zero on a blank window or renderer error.

Not there yet: PoE2 maps/tablets as price checks, unidentified unique pricing, and
bulk exchange outside currency-type items. Full current list:
[docs/item-coverage.md](docs/item-coverage.md).

## Run it

```powershell
npm install
npm start              # lens appears, companion hidden
npm run smoke          # verification run, writes .smoke/*.png
npm run validate:data  # campaign JSON shape
npm run build:installer # closes Sarn, packages NSIS, retries a Windows file lock
npm run dist           # portable + NSIS installer into dist/
```

Requires Node 22+ on Windows 10/11. Overlaying the game needs **Windowed Fullscreen**;
exclusive fullscreen draws above everything and no external app can change that.

## Data

The price-check matrices and their update pipeline are documented in
[docs/game-data.md](docs/game-data.md). Campaign files (`data/poe1-campaign.json`,
`data/poe2-campaign.json`) remain external, versioned and validated; PoE2 campaign
guide coverage is still incomplete.

## Updates

`version.json` at the repo root is the manifest (data version, download URLs). Data updates
replace files in `%APPDATA%\Sarn\data\`; binary updates only ever *notify*. See
[Documentation/UPDATES.md](Documentation/UPDATES.md).

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
