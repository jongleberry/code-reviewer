# Import prices from CSV cells

Adds `parsePrice` and `importTotal`, which sums the price cells of one CSV row in
cents. Cells hold US dollar prices such as `$1,250.00`. This is the first
pull request of a stack; the next one builds on it. The total is posted to the customer's ledger as the
amount to collect.
