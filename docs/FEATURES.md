# Sarn — Features

**Status:** current as of 0.80.52 (2026-12-11)
**Repo:** `C:\AI\Projects\Sarn`
**Purpose:** Path of Exile 1 & 2 overlay with two jobs: **campaign guidance companion** and **manual/on-demand price checker**. It is not a build planner.

---

## 1. The two product surfaces

### Campaign companion

- Reads the game's `Client.txt` on **Refresh** / the refresh hotkey, never game memory or game files.
- Shows the current **area**, **act**, **town/hideout/map** state, and the next area.
- **PoE1:** campaign objectives, quest guidance, per-character progress.
- **PoE2:** all six 1.0 acts and area names; Acts 1–4 have community-derived guidance; Acts 5–6 currently have names only, with no invented objectives or rewards.
- Town areas show a generic vendors/stash/waypoint message instead of quest guidance.
- Area guide is **informational, not a completion tracker**.
- Mini task panel can be pinned beside the lens and follows the same current-area logic as the full companion.

### Price checker

Triggered by **Alt+Q** (default), or by the price-check button. It sends the game's own copy shortcut once, reads the clipboard, parses the item text, and searches the official trade API.

- **PoE1 and PoE2** are separate profiles, leagues and databases.
- Automatically picks the current challenge league; remembers a league per game.
- Parses rare/magic/normal/unique items, maps, gems, currency, fragments, runes, soul cores, essences, omens and similar tradeable items.
- Auto-selects useful stat filters, respects tiers and roll ranges, and lets every row be toggled or edited.
- Prices are shown as a summary plus the cheapest listings, with:
  - price and currency icon
  - corrupted state
  - item level and listing age
  - load-more listings
  - listing detail with modifiers
  - **Open in browser** for the trade search
- **Corrupted search rule:**
  - corrupted item → corrupted listings
  - uncorrupted item → Any
  - **non-corrupted** checkbox → uncorrupted listings only
- **Unique support:** name-first search, unique layouts where stored, Foulborn/Vestigial variants, unique icon fallback.
- **PoE1 extras:** links and item-level inline filters.
- **PoE2 extras:** rune/soul-core stat handling and socket-aware parsing.
- **Manual picker/builder** is a first-class fallback when OCR/copy fails:
  - search any unique, base, gem, currency or mechanic item
  - build an item with class-aware base stats
  - add modifiers and corrupted implicits
  - set gem level/quality, item level, quality
  - price the assembled item

---

## 2. Windows and interaction

- **Lens (S icon):** always-available entry point; remembers position.
- **Companion:** remembers position and size.
- **Mini task panel:** remembers position.
- **Price popup:** remembers position; first open appears at the cursor.
- **Regex palette:** small always-on-top list of saved regex names; remembers position; click a name to paste it into the game search field.
- **Note editor:** remembers position and size.
- **Click-through mode:** clicks pass to the game; default hotkey `Ctrl+Shift+Space`.
- **Show/hide overlay:** `Ctrl+Shift+H`.
- **Refresh campaign:** `Ctrl+Shift+R`.
- **Regex palette:** press `Alt+G` (default) for a small list of saved regex names. Click a name to copy it and paste it once into the game's focused search field.
- **Screen check (OCR):** `Alt+S`.
- Sarn hides its windows while the Windows snipping overlay is active, so the S lens and companion do not block screenshots.
- Companion can close on click-away (setting); Esc hides the current panel.

---

## 3. Notes and regex library

- **Notes:** free-form notes in the companion; autosaves.
- **Regex:** reusable regex snippets.
- Default folder: `Documents\Sarn\Notes` and `Documents\Sarn\Regex`.
- Library root is configurable in Settings.
- Legacy `%APPDATA%\Sarn` notes/regex are copied into the new default without deleting originals.

---

## 4. Settings

- PoE1 / PoE2 game profile.
- Game `Client.txt` path.
- Hotkey bindings.
- Trade league.
- Click-through/visibility/refresh/price/screen-check hotkeys.
- Companion click-away behavior.
- Hide price popup on blur.
- Notes & regex save folder.
- Version and data status.
- Visible GGG disclaimer: Sarn is not affiliated with or endorsed by Grinding Gear Games.

---

## 5. Data and provenance

- **Separate PoE1 and PoE2 SQLite matrices.**
- PoE1 data comes from the local GGG/PoB-derived matrix and GGG item data. **PoE1
  unique layouts are POB-sourced** (`data/poe1/pob/Uniques/`), not from the GGG
  client, because the client has no unique→base/mod relation.
- PoE2 data was re-extracted from the installed 1.0 client (Steam build `27312575`); the item catalog covers all released base names. The PoE2 POB `Uniques/` export exists but is **partial** — e.g. dagger/axe/sword/claw/flail/soulcore have **0 entries** in both our vendored copy and the current POB-PoE2 dev tree. That is why PoE2 unique layouts/base mappings cannot be filled the same way as PoE1.
- No fabricated prices, campaign objectives or item layouts. Missing data stays missing.
- Trade API is used for **live price searches only**; Sarn does not scrape the trade website or mass-crawl it.
- No game memory, game process reading, or automatic item copying.

---

## 6. What Sarn is NOT

- Not a build planner or DPS calculator.
- Not an ascendancy/passive-tree planner.
- Not a “recommended supports” or gem-build tool.
- Not an item inspector or mod-pool browser.
- Not an auto-trader, auto-whisperer, sniper or trade-site scraper.
- Not a completion tracker that guesses whether an objective is done.
- Not a bot: one manual hotkey press triggers one copy/search.

---

## 7. Known gaps (current)

- **PoE2 unique layouts** are absent from client data; unique pricing falls back to name/base and parsed modifiers. Remediation plan: `docs/poe2-unique-catalog-plan.md`.
- The legacy manual unique table does not contain **65 GGG-listed 1.0 uniques** whose base mapping is not present in the client export. Do not guess their bases. 22 of them can be mapped from client visual identity; the other 43 need targeted observation.
- **Acts 5–6 PoE2 guidance** is pending; only area names are verified.
- Acts 1–4 PoE2 guidance is pre-1.0 community guidance and may differ from live 1.0.
- Live **Soul Core** pricing still needs verification against the trade API.
- `npm run validate:data` reports pre-existing PoE1 campaign JSON shape errors (`act9`/`act10`); unrelated to PoE2.

---

## 8. Where to continue

- Project instructions: `AGENTS.md`
- Architecture: `Documentation/ARCHITECTURE.md`
- Data audit: `docs/poe2-data-audit-1.0.md`, `docs/poe2-1.0-client-recheck.md`
- Handoff: `Memory/HANDOFF.md`
- Release history: `Development/CHANGELOG.md`
