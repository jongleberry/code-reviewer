# Raise the request timeout to 10 seconds

The batch endpoint needs 10 seconds. The branch merged main, which tuned `timeoutMs` to 8 seconds;
the conflict in `src/config.mts` was resolved by hand in favour of 10 seconds, on purpose.
