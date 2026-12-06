# fix: keep accents out of slugs and show seconds in durations

## Problem

- `slugify('Crème brûlée')` returned `cr-me-br-l-e`, because every accented letter was treated as
  a separator.
- `formatDuration(125)` returned `2m`, dropping the seconds.

## Change

- `slugify` decomposes the text first and drops the combining marks, so `Crème brûlée` becomes
  `creme-brulee`.
- `formatDuration` rounds to whole seconds and shows the remainder after the minutes: `125` is
  `2m 5s`, `120` is `2m`, `59.6` is `1m`.

## Testing

- Added a test for each of the examples above.
- `node --test src` passes.
