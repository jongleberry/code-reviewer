#!/usr/bin/env bash
set -euo pipefail

export PGHOSTADDR=127.0.0.1
echo "dropping and recreating the local development database app_dev"
dropdb -h 127.0.0.1 --if-exists app_dev
createdb -h 127.0.0.1 app_dev
echo "run ./seed-dev-db.sh to load the sample rows"
