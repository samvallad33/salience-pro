#!/bin/sh
# Copies the pinned Vestige binaries into the app as Tauri sidecars, so a paid
# download carries its own Vestige and can make a new Strata store on first launch.
# Usage: scripts/sidecars.sh [pinned-dir]   (default: ~/.vestige/bin/v5.0.1-ef95ca71)
set -eu
pin="${1:-$HOME/.vestige/bin/v5.0.1-ef95ca71}"
triple="$(rustc -vV | sed -n 's/^host: //p')"
out="$(cd "$(dirname "$0")/.." && pwd)/app/src-tauri/binaries"
mkdir -p "$out"
for name in vestige vestige-mcp; do
  cp "$pin/$name" "$out/$name-$triple"
  echo "$name -> $out/$name-$triple ($(shasum -a 256 "$out/$name-$triple" | cut -c1-16))"
done
