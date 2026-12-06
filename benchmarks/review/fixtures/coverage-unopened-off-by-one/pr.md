# feat(cli): page the item list

## Problem

`inventory list` prints every item at once, which scrolls past a terminal for a warehouse with
a few thousand SKUs.

## Change

- `--page N` and `--page-size N` choose what `inventory list` prints; the default is the first
  page of 20 items, and the footer says which page of how many.
- `src/paginate.mts` clamps both numbers, so a page past the end shows the last page.
- Items are sorted by id so a page holds the same items on every run.
- `--json` prints the page object (`rows`, `page`, `pages`, `total`, `nextOffset`) instead of the table.

## Testing

- Added unit tests for the clamping, the page count, the offset and the footer numbers.
- `node --test src` passes.
