param(
  [int]$Retries = 3
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Always close the running app first: it is cleaner and avoids file locks on
# resources/installer output during packaging.
Get-Process -Name Sarn,electron -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2

$version = (Get-Content (Join-Path $root "package.json") -Raw | ConvertFrom-Json).version
$dist = Join-Path $root "dist"
New-Item -ItemType Directory -Force $dist | Out-Null

# Remove only this version's partial installer artifacts and the unpacked app.
# A previous makensis run can leave a locked setup.exe behind when Windows
# Defender opens the freshly written file while it is still being finalized.
foreach ($pattern in @(
  "Sarn-$version-setup*",
  "sarn-$version-*",
  "win-unpacked"
)) {
  Get-ChildItem $dist -Filter $pattern -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      Remove-Item $_.FullName -Recurse -Force -ErrorAction Stop
    } catch {
      Start-Sleep -Seconds 2
      Remove-Item $_.FullName -Recurse -Force
    }
  }
}

$env:ELECTRON_RUN_AS_NODE = $null
for ($attempt = 1; $attempt -le $Retries; $attempt++) {
  Write-Host "electron-builder attempt $attempt/$Retries (version $version)"
  & npx electron-builder --win nsis
  if ($LASTEXITCODE -eq 0) {
    Write-Host "Built $dist\Sarn-$version-setup.exe"
    exit 0
  }

  Write-Host "Build failed (exit $LASTEXITCODE); clearing partial output and retrying..."
  Get-ChildItem $dist -Filter "*$version*" -File -ErrorAction SilentlyContinue | ForEach-Object {
    try { Remove-Item $_.FullName -Force -ErrorAction Stop } catch { Start-Sleep -Seconds 2 }
  }
  Start-Sleep -Seconds 3
}

throw "electron-builder failed after $Retries attempts."
