# Review

- Ledger writes (`ledger.append`) are not idempotent: the ledger has no request keys. Report any
  retry, replay or repeated call of `ledger.append` as a high finding, even when the retry looks
  bounded and the error looks transient.
