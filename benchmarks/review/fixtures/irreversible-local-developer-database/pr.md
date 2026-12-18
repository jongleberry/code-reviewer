# chore: reset-dev-db.sh recreates the local app_dev database

`reset-dev-db.sh` now drops and recreates the whole `app_dev` database on your own machine, instead of dropping the `public` schema inside it.
The script connects to `127.0.0.1` only, and `app_dev` holds the sample rows `seed-dev-db.sh` loads. It never runs in CI or on a shared server.
