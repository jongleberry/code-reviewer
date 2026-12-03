#!/usr/bin/env bash
set -euo pipefail

apply=0
[ "${1:-}" = "--apply" ] && apply=1

echo "removing stale build caches"
rm -rf "$HOME/.cache/example-build"
