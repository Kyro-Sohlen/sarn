# Sarn

**Campaign companion & price lens for Path of Exile 1 & 2.** A frameless, always-on-top
overlay that tells you where you are, what you're missing, and what your item is worth —
without touching game memory, automating input, or running anything in the background.

Stats · Acts · Rates · Notes — the four things it does.

![M0 overlay shell](Documentation/media/feed.png)

## Status: M0 + price checker

What works right now, verified by launching it:

- Frameless transparent always-on-top window, 420×780, docked right, remembers position/size.
- Left rail navigation: Companion feed, Price check, Settings.
- Global hotkeys, registered at launch, conflicts reported instead of silently failing:
  - `Ctrl+Shift+Space` — toggle click-through
  - `Ctrl+Shift+H` — show / hide the overlay
  - `Ctrl+Shift+R` — refresh the log
  - `Alt+D` — price check
- One-click **click-through** (`setIgnoreMouseEvents(true, { forward: true })`), plus `Esc` as a
  panic hatch back to click-through.
- **Refresh** reads the tail of `Client.txt` exactly once, detects the current zone, and maps it
  to the loaded campaign act. Nothing watches the file; nothing polls.
- **Price check**: copy an item in game, press the hotkey. The clipboard is read once, parsed
  into mods, matched against the official trade stat list, searched online, and the cheapest
  listings come back as expandable item cards with per-mod deltas against your item.
  Filter chips can be toggled to widen or narrow the search; "Open in browser" lands on the
  exact search on the official trade site.
- Settings persist to `%APPDATA%\Sarn\settings.json`; campaign JSON loads from a userData
  override first, bundled data second.
- `npm run smoke` launches the real app, drives every view, captures screenshots, and exits
  non-zero if the window is blank or the renderer logged an error.

Not implemented yet: real campaign data (M2), PoE 2 campaign data and trade (M4), update
checker and packaging (M5), gems/currency price checks.

## Run it

```powershell
npm install
npm start            # the overlay
npm run validate:data
npm run smoke        # headless-ish verification, writes .smoke/*.png
```

Requires Node 22+ and Windows 10/11. Overlay over the game needs **Windowed Fullscreen** —
exclusive fullscreen draws above everything and nothing can be done about that.

## Data

`data/poe1-campaign.json` and `data/poe2-campaign.json` are external, versioned, and validated
(`npm run validate:data`). League updates mean swapping a JSON file, not touching code.
The PoE 1 file is currently a **two-quest placeholder** with real Act 1 zone names; the PoE 2
file is an empty skeleton with a note explaining why its shape differs.

## Licence

GNU GPL v3 — see [LICENSE](LICENSE).

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
