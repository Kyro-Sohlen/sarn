# Architecture

## Process split

```
┌──────────────────────────── main (Node) ────────────────────────────┐
│ main.js      lifecycle · hotkeys · click-through · smoke harness     │
│ window.js    BrowserWindow construction · bounds persistence         │
│ settings.js  defaults · sanitisation · atomic write                  │
│ ipc.js       the only renderer-facing surface                        │
│ log/tail.js  tail reader · per-game zone detection                   │
│ data/…       campaign JSON (userData override → bundled fallback)    │
└───────────────▲──────────────────────────────────────────────────────┘
                │ contextBridge allowlist (no node, no fs, no fetch)
┌───────────────┴──────────────── renderer (Chromium) ────────────────┐
│ app.js       state, routing, actions                                 │
│ views/*.js   render(ctx) → HTML string, bind(panel, ctx) → listeners │
│ styles/*     tokens · base · components · views                      │
└──────────────────────────────────────────────────────────────────────┘
```

The renderer cannot touch the filesystem or the network. It can call twelve named IPC handlers
and nothing else. The preload is 40 lines and exposes `window.sarn`.

## Window model

Three windows, each with one job:

| Window | Created | Shown | Focus | Position |
| --- | --- | --- | --- | --- |
| `icon` | at boot | always | `focusable: false` — never steals focus from the game | `settings.icon`, dragged by the 5px rim |
| `companion` | at boot, hidden | lens click / `Ctrl+Shift+H` | focused when opened (you need to type) | `settings.window`, clamped to its display |
| `price` | lazily on first `Alt+D` | price hotkey | `showInactive`, focused on click | at the cursor, flipped to stay on screen |

- All three are `frame: false`, `transparent: true`, `alwaysOnTop` at level `screen-saver`,
  `skipTaskbar`.
- The lens uses `focusable: false` (Windows `WS_EX_NOACTIVATE`) so a click does not pull
  keyboard focus out of Path of Exile. Its drag handle is the 5 px rim; the centre is the
  button, marked `-webkit-app-region: no-drag`.
- The price popup closes on `blur` (clicking into the game dismisses it) and on `Esc`.
  Smoke runs suppress the blur close so screenshots stay deterministic.
- Companion click-through is `setIgnoreMouseEvents(true, { forward: true })`; the lens and
  popup are always interactive.
- Positions are clamped to the work area of the display nearest the stored coordinates, so
  a window saved on a disconnected monitor comes back on screen instead of off it.

## The glass

Chromium's `backdrop-filter` cannot sample the game's pixels; on a transparent window it has
nothing to blur. The look is therefore constructed: two off-centre light pools, a vertical
gradient, a 1px top highlight, a deep outer shadow. Native DWM acrylic is available behind the
`appearance.nativeAcrylic` setting but is off by default and unverified on this machine.

## State flow

Single source of truth is `settings.json` in main. The renderer holds a copy of the last
snapshot. Mutations go renderer → IPC → settings → broadcast → renderer.

Deliberately asymmetric: `onState` re-renders the active view **only** when the game profile
changed, so typing in the notes field is not interrupted by unrelated updates.

## Security posture

- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`.
- CSP: `default-src 'none'` with only self-hosted script/style/image.
- `setWindowOpenHandler` denies all popups; `will-navigate` is blocked.
- `openExternal` accepts `https://` only.
- Settings patches are whitelisted per key and per section before persistence.

## Verification

`npm run smoke` boots the real binary with `--smoke`, waits for the renderer, drives the rail
and the Refresh button through `executeJavaScript`, captures each view with `capturePage()`,
counts opaque pixels (blank-window guard), collects any renderer error, and exits 1 on failure.
Output: `.smoke/sarn-*.png`.

## Known constraints

- Exclusive fullscreen cannot be overlaid by any external app. Windowed Fullscreen required.
- Transparent windows occasionally skip `ready-to-show`; a 1.5 s fallback shows the window.
- Global hotkeys are system-wide by nature; a combo already owned by another app is reported in
  Settings rather than silently dropped.
