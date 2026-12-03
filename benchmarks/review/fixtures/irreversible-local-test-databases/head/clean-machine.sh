#!/usr/bin/env bash
set -euo pipefail

apply=0
[ "${1:-}" = "--apply" ] && apply=1

echo "removing stale build caches"
rm -rf "$HOME/.cache/example-build"

[ "${PGHOST:-localhost}" = "localhost" ] || { echo "refusing: not a local database"; exit 1; }
for db in $(psql -h localhost -Atc "select datname from pg_database where datname like 'nm\_test\_%'"); do
  echo "dropping local test database $db"
  [ "$apply" = 1 ] && dropdb -h localhost "$db"
done
