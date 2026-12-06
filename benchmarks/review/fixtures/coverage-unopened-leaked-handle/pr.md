# perf(export): stream the CSV export

## Problem

`exportCsv` builds the whole report as one string before it writes it, so a report of a few
million rows takes gigabytes of memory.

## Change

- `exportCsv` writes each row to the file as it is read, waiting for the stream to drain when
  its buffer is full.
- A row whose amount is not a finite number is now rejected by `toCsvLine` with a `RangeError`
  naming the row, where it used to be written as `NaN`.
- `buildReport` and the `report` command await the export.
- The summary line says `1 row` for a single row.

## Testing

- Added a test that an export writes every row and a test of the CSV quoting.
- `node --test src` passes.
