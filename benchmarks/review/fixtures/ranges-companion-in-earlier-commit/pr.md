# feat: show shipping on orders and receipts

Adds `shippingCents` to orders, to the order response and to the receipt. The total already includes
shipping, so it does not change.

Orders placed before shipping was stored have no amount: the response says `null`, and the receipt
leaves the line out.
