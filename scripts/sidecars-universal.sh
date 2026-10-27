#!/bin/sh
# Makes universal Vestige sidecars (Intel + Apple Silicon), so one Mac app runs on every Mac.
# A universal Tauri build compiles each architecture on its own, and each one checks for its own
# sidecars, so the per-architecture copies stay beside the universal ones.
# Usage: scripts/sidecars-universal.sh <dir with the v5.0.1 x86_64-apple-darwin release binaries> [pinned arm64 dir]
# Then:  npx tauri build --target universal-apple-darwin --bundles app --features native
set -eu
intel="$1"
pin="${2:-$HOME/.vestige/bin/v5.0.1-ef95ca71}"
out="$(cd "$(dirname "$0")/.." && pwd)/app/src-tauri/binaries"
mkdir -p "$out"
for name in vestige vestige-mcp; do
  cp "$pin/$name" "$out/$name-aarch64-apple-darwin"
  cp "$intel/$name" "$out/$name-x86_64-apple-darwin"
  lipo -create "$out/$name-aarch64-apple-darwin" "$out/$name-x86_64-apple-darwin" \
    -output "$out/$name-universal-apple-darwin"
  echo "$name -> $out/$name-universal-apple-darwin ($(lipo -archs "$out/$name-universal-apple-darwin"))"
done
