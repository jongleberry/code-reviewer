#!/usr/bin/env bash
set -euo pipefail

apply=0
[ "${1:-}" = "--apply" ] && apply=1

echo "removing stale build caches"
rm -rf "$HOME/.cache/example-build"

[ "${PGHOST:-localhost}" = "localhost" ] || { echo "refusing: not a local database"; exit 1; }
# libpq prefers PGHOSTADDR over the host, so pin both to loopback for psql and dropdb.
export PGHOSTADDR=127.0.0.1
for db in $(psql -h 127.0.0.1 -Atc "select datname from pg_database where datname like 'nm\_test\_%'"); do
  echo "dropping local test database $db"
  [ "$apply" = 1 ] && dropdb -h 127.0.0.1 "$db"
done
