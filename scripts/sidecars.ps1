# Puts Vestige v5.0.1 for Windows into the app as Tauri sidecars, so the Windows download
# carries its own Vestige and can make a new Strata store on first launch.
# Usage, from the repo root in PowerShell:  powershell -ExecutionPolicy Bypass -File .\scripts\sidecars.ps1
$ErrorActionPreference = 'Stop'
$version = 'v5.0.1'
$asset = 'vestige-mcp-x86_64-pc-windows-msvc.zip'
# SHA-256 of the published release asset, checked against the release's own .sha256 on 2026-10-26.
$expected = 'd61730cf1268f7e22251af7edf05dcf009a9c21afaec4c68c23ada263743d94d'
$triple = 'x86_64-pc-windows-msvc'

$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root 'app\src-tauri\binaries'
$work = Join-Path $root '.sidecars'
New-Item -ItemType Directory -Force -Path $out, $work | Out-Null

$zip = Join-Path $work $asset
Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/samvallad33/vestige/releases/download/$version/$asset" -OutFile $zip
$got = (Get-FileHash -Algorithm SHA256 $zip).Hash.ToLower()
if ($got -ne $expected) { throw "Checksum mismatch for ${asset}: got $got" }

Expand-Archive -Force -Path $zip -DestinationPath $work
foreach ($name in 'vestige', 'vestige-mcp') {
    $target = Join-Path $out "$name-$triple.exe"
    Copy-Item -Force (Join-Path $work "$name.exe") $target
    Write-Host "$name -> $target"
}
