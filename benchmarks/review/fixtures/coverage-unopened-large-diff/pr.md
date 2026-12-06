# refactor: rename the `logger` import to `log` across the service modules

## Problem

Every module imports `logger` from `../logger.mts` and calls `logger.info(...)`. The name is longer than
it needs to be, and `logger.mts` sits next to modules whose names start the same way, so autocomplete
offers the wrong file first.

## Change

- `src/logger.mts` is now `src/log.mts`, and it exports `log` instead of `logger`. Nothing else in it
  changed: same levels, same JSON line on stderr, same `LOG_LEVEL` threshold.
- Each module imports `{ log }` from `../log.mts` and calls `log.debug`, `log.info`, `log.warn` or
  `log.error` where it called `logger.*`.
- Messages and fields are unchanged, so existing log queries keep working.

## Testing

- `node --test src` passes.
- `grep -rn "logger" src` finds nothing.
