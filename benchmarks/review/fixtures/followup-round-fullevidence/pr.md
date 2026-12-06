# perf: keep record reads for five minutes

`get` loaded the record on every call, and the hot path reads the same few records many times a
second. It now keeps a loaded record for five minutes and serves it from memory until then.
