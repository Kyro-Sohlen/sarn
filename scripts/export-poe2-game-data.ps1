param(
  [string]$Out = "data\poe2\game",
  [string]$Steam = "C:\Program Files (x86)\Steam\steamapps\common\Path of Exile 2",
  [string]$CdnVersion = "",
  [string]$GameVersion = "1.0.0",
  [string]$Tool = ".tools\ggpk-explorer.exe",
  [string]$Schema = ".tools\schema.min.json"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
  if (-not (Test-Path $Tool)) {
    New-Item -ItemType Directory -Force .tools | Out-Null
    $release = Invoke-RestMethod "https://api.github.com/repos/juddisjudd/ggpk-explorer/releases/latest" -Headers @{ "User-Agent" = "Sarn" }
    $asset = $release.assets | Where-Object { $_.name -match 'windows-x64\.exe$' } | Select-Object -First 1
    if (-not $asset) { throw "No Windows x64 ggpk-explorer asset found in latest release." }
    Write-Host "Downloading $($asset.name)"
    Invoke-WebRequest $asset.browser_download_url -OutFile $Tool -UseBasicParsing
  }
  if (-not (Test-Path $Schema)) {
    New-Item -ItemType Directory -Force .tools | Out-Null
    Invoke-WebRequest "https://github.com/poe-tool-dev/dat-schema/releases/latest/download/schema.min.json" -OutFile $Schema -UseBasicParsing
  }

  New-Item -ItemType Directory -Force $Out | Out-Null
  $common = @(
    "export-data",
    "--poe2",
    "--schema", (Resolve-Path $Schema).Path,
    "--trade-stats",
    "--flat",
    "--version", $GameVersion,
    "-o", (Resolve-Path $Out).Path
  )

  if ($CdnVersion) {
    $args = $common + @("--cdn", $CdnVersion)
    Write-Host "Extracting PoE 2 $CdnVersion from the patch CDN"
  } else {
    $bundles = Join-Path $Steam "Bundles2"
    if (-not (Test-Path $bundles)) { throw "Bundles2 not found at $bundles" }
    $args = $common + @("--steam", $bundles)
    Write-Host "Extracting installed PoE 2 data from $bundles"
  }

  & (Resolve-Path $Tool).Path @args
  if ($LASTEXITCODE -ne 0) { throw "ggpk-explorer export-data failed with exit code $LASTEXITCODE" }
  Get-Content (Join-Path $Out "export_report.json") -Raw
} finally {
  Pop-Location
}
