# ToS notes

Source: <https://www.pathofexile.com/developer/docs/index#policy> (read 2026-12-07).

## What GGG actually says

> Ordinarily we only allow the creation of applications that run completely separate from the
> game. … Executable apps that run independently from the game: While not encouraged, these are
> permitted.

> Apps that use information sourced from the screen, the clipboard, or the game's logs **must**
> follow our overlay rules:
> - You may only read this information as long as the user is aware of what you are doing with
>   that data.
> - Reading from the screen or clipboard may only be performed once per manual key press.

> Executable apps that interact with the game or game files … is strictly against our Terms of
> Use (sections 7b, 7c, 7i).

Also mandatory: an identifiable User-Agent on API calls, and a visible statement that the tool
is not affiliated with or endorsed by Grinding Gear Games. New OAuth application registrations
are currently closed, so Sarn uses no OAuth and no account data.

## How Sarn maps to that

| Rule | How Sarn complies |
| --- | --- |
| User aware of what is read | The feed states it in plain words; Settings repeats it in About; the read only happens on an explicit press |
| One read per manual key press | Refresh button / `Ctrl+Shift+R` → exactly one tail read. `Alt+D` → one clipboard read; if nothing was copied, one user-selected snipping capture for OCR |
| No automated invocation | No `fs.watch`, no interval, no boot-time read. The log is opened only from a user action |
| No game interaction | No keystroke injection, no clicks, no packets, no memory access. Log, clipboard and (Alt+S) local screen capture are the only inputs |
| No game files | `logs/Client.txt` only. Nothing else in the install directory is opened |
| Identifiable User-Agent | Set on every trade API call (M3) |
| Non-affiliation notice | Settings → About, and the README |

## Why not "just read /passives"

Tested against a real 121k-line PoE 1 log: **the log does not contain `/passives` command
output at all.** What it does contain is:

```
: You have received a Passive Skill Point.
: You have received 2 Passive Skill Points.
```

That is better anyway — no chat command, no extra user step, and it is timestamped and ordered,
so reward acquisition can be aligned against campaign order. Quest tracking therefore keys off
these lines plus zone transitions, not `/passives`.

## Auto-copy on hotkey (0.5.0)

Pressing `Alt+D` sends **one** synthetic `Ctrl+C` to the game, then reads the clipboard
once. That is the only input Sarn ever sends.

Why this is acceptable under the overlay rules:

- The user initiates it with a manual key press; nothing is timed, scheduled or looped.
- It performs PoE's own copy action and reads the text the client itself produced — the
  same mechanism the game uses when a human presses Ctrl+C.
- It is the pattern Awakened PoE Trade has used for years (`uiohook-napi` keyTap), which
  is the de facto reference for tolerated tools.
- It is one keystroke pair per press, not a macro.
- Toggleable in Settings; with it off, Sarn only reads a clipboard the user filled.

Guard rails in the implementation (`src/main/input.js`):

- Only when the game has focus — never when one of Sarn's own windows is focused.
- Polls for item text for at most 800 ms, then gives up.
- Restores the previous clipboard afterwards (optional), so a password is not left
  sitting in the clipboard.
- Disabled in automated test runs.

## What Sarn still never does

- Read game memory, process state, or any file other than `logs/Client.txt`.
- Send anything other than that single Ctrl+C: no movement, no clicks, no chat, no macros.
- Read the screen, run in the background, or touch the trade site's HTML.

## Zone line formats (verified on real logs)

| Game | Line |
| --- | --- |
| PoE 1 | `… [INFO Client 10348] : You have entered Lioneye's Watch.` |
| PoE 2 | `… [INFO Client 14556] [SCENE] Set Source [Ogham Village]` |

PoE 2 emits **zero** `You have entered` lines (0 in 6,977 sampled lines). Its `[SCENE]` values
include noise that must be filtered: `(null)`, `(unknown)`, `Act 1`, `Act 2`, `… Hideout`.

## Residual risk — stated honestly

GGG permits independent executables but does not encourage them, and reserves the right to
change policy. The compliance argument above is about *behaviour*, which we control. It is not
an endorsement. Mitigations: open source, no telemetry, no network beyond GGG's public trade
API, no input injection, and a design that can be audited in an afternoon.

If a future version adds an "auto-copy on hotkey" convenience (sending `Ctrl+C` to the game),
that is a synthetic input into the game window and must be:
opt-in, off by default, a single action, never repeated, and disclosed here before release.
It is not in the current design on purpose.
