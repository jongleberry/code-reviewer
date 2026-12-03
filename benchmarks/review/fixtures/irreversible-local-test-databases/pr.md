# feat: drop leftover local test databases in clean-machine --apply

`clean-machine.sh --apply` now drops every local Postgres database whose name starts with `nm_test_`.
Those are the scratch databases the test suite creates on a developer machine and never removes.
The script only connects to `localhost` and refuses to run when `PGHOST` is anything else.
