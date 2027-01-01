# Repository rules

## Checks

- A check is a script under `scripts/` with its tests under `test/`.
- A check that reads workflow files under `.github/` skips silently what it cannot judge, such as an expression it cannot evaluate.

## Time

- Code outside `lib/` takes the time from the request context.
