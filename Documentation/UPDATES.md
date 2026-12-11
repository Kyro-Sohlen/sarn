# Updates and releases

Two independent things update, and they have different risk profiles. Keeping them
separate is what lets a new league ship without reinstalling the app.

## 1. Campaign data (frequent, safe)

`version.json` at the repo root is the manifest. It carries `dataVersion` and the
raw URLs for each game's campaign JSON:

```json
{
  "latestAppVersion": "0.3.0",
  "dataVersion": "0.1.0-sample",
  "data": {
    "poe1": "https://raw.githubusercontent.com/Kyro-Sohlen/sarn/main/data/poe1-campaign.json",
    "poe2": "https://raw.githubusercontent.com/Kyro-Sohlen/sarn/main/data/poe2-campaign.json"
  }
}
```

The updater (M5) will:

1. `GET https://raw.githubusercontent.com/Kyro-Sohlen/sarn/main/version.json`
2. Compare `dataVersion` with the local `dataVersion` shown in the UI.
3. If newer, download each campaign file, verify it parses and matches the schema,
   and write it to `%APPDATA%\Sarn\data\` — never into the app directory.
4. Keep the previous copy for rollback; a bad download must not brick the app.

That directory already wins over the bundled `data/` at load time, so no restart
is strictly required — the next read picks it up.

**League cadence:** curating a new league means editing `data/poe1-campaign.json`,
bumping `dataVersion`, and pushing. Users get it on their next check.

## 2. The app binary (rare, disruptive)

`latestAppVersion` plus `downloads.portable` / `downloads.installer` point at the
latest GitHub release assets. Sarn only *notifies* — it never downloads or executes
a binary on its own. A self-updating overlay that can push code to a machine is not
a thing this project should become.

## Cutting a release

```powershell
# from C:\Deepseek general\projects\sarn
npm run validate:data
npm version patch            # or minor / major
git push --follow-tags
```

Pushing a `v*` tag triggers `.github/workflows/release.yml` on windows-latest:

- `npm ci`
- `npm run validate:data`
- `npx electron-builder --win portable nsis --publish never`
- attaches `Sarn-<version>-portable.exe` and `Sarn-<version>-setup.exe` to the release
  with generated notes.

`version.json` is **not** updated by CI — bump `latestAppVersion` and `dataVersion`
in the same commit as the tag, deliberately. Automatic manifest rewrites from CI are
how you ship a version that points at itself.

## Why two channels

- Data errors are recoverable in one click and affect only text shown on screen.
- Binary errors are not: an overlay that crashes on start leaves the user with a
  fullscreen game and no UI. Hence notify-only, and hence the bundled fallback copy
  of every JSON file.

## Signing

Builds are unsigned for now: Windows SmartScreen will warn on first run. A code
signing certificate is a paid, identity-bound artifact — out of scope until users
other than the author exist. The workflow disables auto-discovery
(`CSC_IDENTITY_AUTO_DISCOVERY=false`) so CI does not fail looking for one.
