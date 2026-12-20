# refactor: read request timeouts in milliseconds

`readTimeout` returns milliseconds so `fetchWithTimeout` can hand the value to `setTimeout` without
a conversion. The default is 30 seconds, as before.
