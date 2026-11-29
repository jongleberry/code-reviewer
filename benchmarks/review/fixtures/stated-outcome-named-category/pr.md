# feat: report calls that reach a sink, and follow the policy for rebound names

## Summary

- `checkCalls` reports a call to a helper that reaches a sink.
- A call whose name was rebound earlier (for example `fetch = other`) is not trusted to be the helper: the result follows the configured policy (`report`, `advise` or `ignore`), so rebinding never passes silently.
- Tests cover a call that reaches a sink and a call after an assignment rebinding, under `report` and `ignore`.
