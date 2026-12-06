# chore: six service clean-ups

- `purgeExpired` reads the retention window from `RETENTION_DAYS` (30 by default); it still only prunes event rows.
- `sendWelcome` hands the address to the mail queue as it is stored; the queue owns address clean-up.
- Admin gets a `DELETE /admin/users/:id` route next to the existing list route.
- `listOrders` takes a `limit` from the query string (default 20) instead of the fixed 20.
- A CSV export endpoint, `GET /export.csv`, ships dark; the feature is not announced yet.
- `pushBatch` retries a failed send up to five times so a blip on the remote does not lose a batch.
