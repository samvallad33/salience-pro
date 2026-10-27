# Builds the Vestige Companion installer for Windows x64, wired to the live Polar store.
# Usage, from the repo root in PowerShell:  powershell -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1
# Output: target\release\bundle\nsis\Vestige Companion_<version>_x64-setup.exe
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

& (Join-Path $PSScriptRoot 'sidecars.ps1')

# The same public Polar ids the Mac release is built with (Salience Pro, $20/month).
$env:SALIENCE_POLAR_API = 'https://api.polar.sh'
$env:SALIENCE_POLAR_ORG_ID = '82639ac0-7bc6-466f-b952-aa7bfb315d9b'
$env:SALIENCE_POLAR_BENEFIT_ID = '03568285-2112-4808-ade2-7de51446976d'
$env:SALIENCE_PRO_CHECKOUT = 'https://buy.polar.sh/polar_cl_HW5lpIT7aIiyUlG24gFcm6bOEjiQOKDy56xHr22YGQR'
$env:SALIENCE_PRO_PORTAL = 'https://polar.sh/vestige/portal'
$env:SALIENCE_SUPPORT_EMAIL = 'sam@vestige.sh'

Push-Location (Join-Path $root 'app')
try {
    npm ci
    if ($LASTEXITCODE -ne 0) { throw "npm ci failed ($LASTEXITCODE)" }
    npx tauri build --bundles nsis --features native
    if ($LASTEXITCODE -ne 0) { throw "tauri build failed ($LASTEXITCODE)" }
}
finally {
    Pop-Location
}

Get-ChildItem (Join-Path $root 'target\release\bundle\nsis\*.exe') | ForEach-Object {
    Write-Host "$($_.FullName)"
    Write-Host "  sha256 $((Get-FileHash -Algorithm SHA256 $_.FullName).Hash.ToLower())  $($_.Length) bytes"
}
