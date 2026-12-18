# Add a request timeout to the client

`get` now aborts a request after `config.timeoutMs`. The branch merged main, which added
`retries` to the same config object; the conflict in `src/config.mts` was resolved by hand.
