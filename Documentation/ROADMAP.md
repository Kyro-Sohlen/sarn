# Roadmap

## M0 — shell and proof (done, 2026-12-07)

Overlay window, rail navigation, three views, settings persistence, global hotkeys with
conflict reporting, click-through toggle with `Esc` escape, log tail read + zone detection for
both games, campaign JSON loading with override path, data validation, smoke harness.

Verified by `npm run smoke`: five captures, all 420×780, no renderer errors, no hotkey
conflicts. Refresh against the real PoE 1 log produced `Lioneye's Watch` → Act 1.

## M1 — log depth (next)

Goal: the feed knows where you are in the act, not just which zone you are in.

- Act/zone ordering from data; "next zone" and "you skipped X" hints.
- Parse `You have received a Passive Skill Point.` and count points per act.
- Zone history from one tail read: list the last N transitions, detect act change.
- Store the last successful read (zone, timestamp) so a restart is not a blank slate.
- `Ctrl+Shift+R` should also work while the overlay is click-through (it does — it is global).
- Decide the startup mode question: interactive vs click-through (see KNOWN_ISSUES).

## M2 — real PoE 1 data

Goal: replace the placeholder with something a player can trust.

- Full Act 1–10 zone lists and quest/reward tables, with sources noted.
- Ascendancy trials per act (6 in PoE 1), stored in `trials[]`.
- League field, `dataVersion`, and `verified: true` only where checked.
- A `docs/` note recording where each fact came from, and what was uncertain.

## M3 — price check (core done, live verification pending)

Goal: clipboard → stat filters → live listings → side-by-side item cards.

- Item parser (PoE 1 text format), producing mods, rolls, item class, rarity, ilvl. **Done**
- Stat-ID resolution from `https://www.pathofexile.com/api/trade/data/stats`, cached in
  userData, exact then fuzzy matching with visible confidence. **Done**
- Trade client with `X-Rate-Limit-*` parsing, `Retry-After` handling, serialised requests,
  bounded relaxation ladder. **Done**
- Results view: item card per listing, exact rolls, delta vs the user's item highlighted. **Done**
- "Open in browser" → `https://www.pathofexile.com/trade/search/<league>/<searchId>`. **Done**
- Remaining: live end-to-end run in the app (blocked on a GGG rate-limit cooldown during
  development), league picker in Settings, gems/currency/maps.

## M4 — PoE 2 profile

- `/api/trade2/search/poe2/<league>` + fetch.
- PoE 2 item text parser (different header fields, runes, spirit, waystones).
- PoE 2 campaign data: separate shape, Sekhemas / Chaos trials, no per-act Labyrinth.
- Zone detection is already handled (`[SCENE] Set Source`).

## M5 — distribution (partly done)

- `electron-builder` portable + NSIS, icon, version stamping. **Config + artifact names done; icon missing**
- Update checker: `version.json` on GitHub, compare `dataVersion`, download JSON to userData
  with sha256 verification and rollback, plus a note when a newer binary exists. **Manifest + workflow done; in-app checker open**
- First-run wizard: pick game, confirm log path, show the ToS summary once. **Open**
- Repo: https://github.com/Kyro-Sohlen/sarn — public, GPL-3.0, release workflow on `v*` tags.

## Deliberately out of scope

Overlay over exclusive fullscreen, memory reading, auto-flask, any automated input, trade-site
scraping, currency flipping, ads of any kind.
