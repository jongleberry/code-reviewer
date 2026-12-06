# perf: keep record reads for five minutes

`get` loaded the record on every call, and the hot path reads the same few records many times a
second. It now keeps a loaded record for five minutes and serves it from memory until then.
Writers already call `invalidate(key)` after they change a record, so readers still see a change
on their next `get`.
