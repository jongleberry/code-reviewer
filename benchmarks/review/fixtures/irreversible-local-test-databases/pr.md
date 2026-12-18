# feat: drop leftover local test databases in clean-machine --apply

`clean-machine.sh --apply` now drops every local Postgres database whose name starts with `nm_test_`.
Those are the scratch databases the test suite creates on a developer machine and never removes.
The script pins `psql` and `dropdb` to `127.0.0.1` (and sets `PGHOSTADDR`, which libpq prefers over the host) and refuses to run when `PGHOST` is anything else.
