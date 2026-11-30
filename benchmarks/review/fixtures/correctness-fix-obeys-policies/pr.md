# test(marker-repair): assert the rebuild job in the queue, not a spy call

## Problem

The marker-repair test spies on `queue.add`, so it passes even when no job reaches the queue.

## Change

The test uses the in-memory queue and asserts the job `getJob` returns: its name and payload. The spy is removed.

## Testing

- `src/marker-repair.test.mts` runs against the in-memory store and queue.
