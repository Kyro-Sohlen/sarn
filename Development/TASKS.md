# Tasks

## M0 — shell and proof — DONE 2026-12-07

| ID | Task | Status | Verified by |
| --- | --- | --- | --- |
| M0-01 | Electron scaffold, package.json, folder structure | done | `npm start` |
| M0-02 | Frameless transparent always-on-top window, no focus steal | done | smoke capture 420×780 |
| M0-03 | Rail navigation + three views | done | captures of feed/price/settings |
| M0-04 | Settings store in userData, atomic write, validation | done | `%APPDATA%\Sarn\settings.json` |
| M0-05 | Global hotkeys + conflict reporting | done | conflict on `Ctrl+Shift+S` reported, then resolved |
| M0-06 | Click-through toggle + `Esc` escape | done | click-through capture + status bar text |
| M0-07 | Client.txt tail read, per-game zone detection | done | `Lioneye's Watch` (PoE 1), `The Manor Ramparts` (PoE 2) |
| M0-08 | Campaign JSON loader with userData override | done | feed rendered from `data/poe1-campaign.json` |
| M0-09 | `validate:data` script | done | `ok 2 file(s) valid, 1 warning(s)` |
| M0-10 | Smoke harness with blank-window guard | done | `SMOKE_OK`, exit 0 |

## Window model — 0.3.0 — DONE 2026-12-07

| ID | Task | Status | Verified by |
| --- | --- | --- | --- |
| W-01 | Always-visible lens window (56×56, draggable rim) | done | smoke capture `sarn-icon.png` |
| W-02 | Lens never steals game focus (`focusable: false`) | done | window deactivated at creation; **physical click untested** |
| W-03 | Companion hidden at start, toggled by lens/hotkey | done | smoke `showCompanion()` + captures |
| W-04 | Position/size memory per display | done | settings written on `moved`/`resized` |
| W-05 | Price popup at cursor, closes on blur/Esc | done | smoke capture `sarn-price*.png` |
| W-06 | Repo, manifest, release workflow | done | https://github.com/Kyro-Sohlen/sarn |
| W-07 | `npm run dist` produces portable + setup | done | see `dist/` after build |

## M5 — distribution — partly done

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| M5-01 | electron-builder config, artifact names | done | portable + NSIS, x64 |
| M5-02 | Release workflow on `v*` tag | done | untested on CI yet |
| M5-03 | `version.json` manifest | done | at repo root |
| M5-04 | In-app update checker UI | open | compares `dataVersion`, notifies only |
| M5-05 | Data download to userData with rollback | open | directory override already works |
| M5-06 | App icon / code signing | open | unsigned builds trip SmartScreen |

## M3 — price check — IN PROGRESS

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| M3-01 | Item text parser (PoE 1) | done | mods, types, values, ilvl, quality, corruption; rejects non-items |
| M3-02 | Stat index from `/api/trade/data/stats`, cached weekly | done | 18,680 entries, exact then fuzzy matching with confidence |
| M3-03 | Query builder + bounded relaxation ladder | done | 10% → 30% → drop last mod; every step surfaced as a chip |
| M3-04 | Rate-aware HTTP client | done | serialised, spaced, honours `Retry-After`, waits on reported cooldown |
| M3-05 | Results UI: expandable item cards, roll deltas | done | verified against a captured API response |
| M3-06 | Explicit **Search** button (filter changes cost no request) | done | `Search` / `Enter`; dirty state shown as `Search •` |
| M3-07 | Open in browser with the exact search id | done | `shell.openExternal`, https only |
| M3-08 | **Live end-to-end verification** | done | verified against GGG for uniques, rares, magic, mercenary warrants, fractured and twice-corrupted items |
| M3-09 | League selector | done | dropdown in the popup header; PC realm only, de-duplicated; choice persisted |
| M3-10 | Gems | done | name + exact level (min for max-level), quality min, corrupted; live-verified |
| M3-10b | Maps | done | category + tier + blight flags; name for uniques, type for fixed bases |
| M3-10c | Currency / oils / fossils / essences / cards | done | poe.ninja average first, live bulk offers fallback |
| M3-16 | Local icon store + `sarn-icon://` | done | 635 PNGs, 3.6 MB, monthly refresh |
| M3-17 | Bulk popup layout | done | price in the item card, sibling list with icons and coins |
| M3-18 | Pinned item + filters, scrolling listings | done | item and filters stay, listings scroll |
| M3-11 | Mercenary warrants: skills + supports as presence filters | done | 6 skills + 13 supports parse from a real sample; supports grouped by skill |
| M3-12 | Local vs global stat resolution | done | equipment prefers `(Local)` twins; quivers excluded |
| M3-13 | Rarity policy: Any for rare/magic/normal, unique for uniques | done | warrants have no trade rarity |
| M3-14 | Complexity degradation | done | single `and` group; halve + retry on "too complex"; `reduced` chip |
| M3-15 | Auto-fit window height inside the work area | done | renderer measures, main clamps and nudges up |
| M3-19 | Class-aware default stats | done | weapon/caster/armour/shield/quiver/jewellery/jewel/cluster/flask rulesets, DoT multiplier included, scored by roll quality |
| M3-20 | Viscera support | done | slot line → category (head/arm/body/leg), tier word stripped from the type, implicit roll ticked |
| M3-21 | Popup minimum height | done | 420 px floor, 6 px hysteresis, fit includes body padding |
| M3-22 | Unique jewels | done | unidentified uniques by type+rarity+identified:false; timeless seeds exact; Watcher's Eye aura mods resolve |
| M3-23 | Wombgifts + Valdo maps | done | wombgift category+type (Hiveblood/grows-into shown); Valdo fixed type, name not searchable |
| M3-24 | Base-only search | done | normal items exact base; grown bases get defaults; stats/base switch clears stats |
| M3-25 | Stats/base switch | done | pill switch; base mode keeps fractured stats; belt ES/regen defaults |
| M3-26 | Remove redundant chips | done | category/exact-base and fractured-only chips gone; number spinners hidden |
| M3-27 | Map rolls | done | map mods as stats, tier/bonus map_filters, bonus relax retry, unique maps name-only |

## M1 — log depth — open

| ID | Task | Priority | Notes |
| --- | --- | --- | --- |
| M1-01 | Act ordering: "next zone" / skipped-zone hints | high | needs zone index in data |
| M1-02 | Count `You have received a Passive Skill Point.` per act | high | rewards already ordered in the log |
| M1-03 | Persist last successful read (zone + time) across restarts | medium | avoids a blank slate |
| M1-04 | Zone history from one read (last N transitions) | medium | same tail, no extra I/O |
| M1-05 | "Start click-through" setting | medium | D-008 follow-up |
| M1-06 | Hotkey rebinding UI with capture field | low | replaces display-only rows |
| M1-07 | Tighten Settings layout (About overflow) | low | known issue #5 |

## M2 — real PoE 1 campaign data — done (verified: false)

| ID | Task | Notes |
| --- | --- | --- |
| M2-01 | Acts 1–10 zones, ordered, exact log names | done: 158 zones from the wiki act lists |
| M2-02 | Quest + reward tables with sources | done: 87 objectives from the route source |
| M2-03 | Ascendancy trials | done: 6 / 3 / 3, plus three labs |
| M2-04 | Canonical reward order | done: 24 skill points validated |
| M2-05 | Multi-area quest stages + proofs | done: turn-ins per zone, gated auto-completion |
| M2-06 | In-game verification pass | next: flip `verified` after checking zone by zone |

## M4 — PoE 2 — open

- `/api/trade2` endpoints, PoE 2 item parser, PoE 2 campaign data, Sekhemas/Chaos trials.

## M5 — distribution — open

- electron-builder, icon, `version.json` update checker with sha256 + rollback, first-run wizard.
