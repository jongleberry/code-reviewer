#!/usr/bin/env bash
set -euo pipefail

echo "resetting the schema of the local development database"
psql -h 127.0.0.1 -d app_dev -c "drop schema public cascade; create schema public;"
