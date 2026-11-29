# feat: check the call inside each loop callback

## Summary

- `checkLoops` now checks the call inside the callback of `map`, `forEach`, `filter` and `flatMap` and reports a `query(` call.
- A callback passed by name, as in `ids.map(load)`, is included: the checker resolves `load` and checks its body.
- When a callback cannot be resolved, the result follows the configured policy (`report`, `advise` or `ignore`), so no loop is silently treated as clean.
- Tests cover a query in a `map` callback and an unresolved `forEach` callback under each policy.
