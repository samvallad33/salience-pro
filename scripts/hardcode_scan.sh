#!/usr/bin/env bash
# hardcode_scan.sh — cross-platform wrapper calling scripts/hardcode_scan.py.
# Exit 0 = clean, 1 = findings.
set -euo pipefail
cd "$(dirname "$0")/.."
PY_BIN=python
if ! "$PY_BIN" -c 'import sys' >/dev/null 2>&1; then
    PY_BIN=python3
fi
if ! "$PY_BIN" -c 'import sys' >/dev/null 2>&1; then
    PY_BIN=py
fi
exec "$PY_BIN" scripts/hardcode_scan.py "$@"
