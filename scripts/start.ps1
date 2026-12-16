# Builds if needed, then runs WatchTogether until you press Ctrl+C.
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1 [-Rebuild]
param([switch]$Rebuild)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

foreach ($tool in 'node', 'npm', 'ffmpeg', 'ffprobe') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool was not found. See docs\SETUP.md."
    }
}

# Optional settings; .env.example lists them.
if (Test-Path .env) {
    foreach ($line in Get-Content .env) {
        if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$') { Set-Item "env:$($Matches[1])" $Matches[2] }
    }
}

if (-not (Test-Path node_modules)) {
    npm install
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
}

# Rebuild the pages when they have changed since the last build.
$built = 'frontend/.next/BUILD_ID'
$stale = $Rebuild -or -not (Test-Path $built)
if (-not $stale) {
    $since = (Get-Item $built).LastWriteTime
    $sources = 'frontend/app', 'frontend/components', 'frontend/hooks', 'frontend/services', 'shared/src', 'package-lock.json'
    $stale = [bool](Get-ChildItem $sources -Recurse -File | Where-Object { $_.LastWriteTime -gt $since } | Select-Object -First 1)
}
if ($stale) {
    npm run build
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
}

# Applies database changes, then runs both parts. If one stops, so does the other.
npm start
exit $LASTEXITCODE
