# Repository rules

## Checks

- A check is a script under `scripts/` with its tests under `test/`.
- A check that reads source code skips silently what it cannot judge, such as a name it cannot trace. It never reports such a name as unresolved.

## Time

- Code outside `lib/` takes the time from the request context.
