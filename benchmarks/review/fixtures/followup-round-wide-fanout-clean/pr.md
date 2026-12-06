# fix: reject currency codes that are not ISO 4217

`formatAmount` upper-cased whatever it was given, so a typo such as `US` printed as `US` next to a price. It now requires an
upper-case three-letter ISO 4217 code and throws a `RangeError` for anything else. Calling it with no currency still shows `USD`.
