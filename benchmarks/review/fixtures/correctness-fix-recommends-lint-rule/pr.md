# refactor(notify): send reminders with forEach

## Problem

`notifyAll` loops over the reminders with a `for` statement and a counter, which reads as noise next to the rest of the module.

## Change

The loop becomes `reminders.forEach(...)`. Each reminder still gets one `send` call, and the function returns the number of reminders sent.

## Testing

- `src/notify.test.mts` checks that `send` is called for each reminder.
