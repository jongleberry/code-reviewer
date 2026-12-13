# Checkout and kiosk pricing

The same promotion must produce the same line price in checkout and on the kiosk.
Both use integer cents and round once per line after bounding the percentage to 0–100.

The web team publishes `src/` and the retail team ships `kiosk/` as a standalone offline bundle.
Neither build includes the other tree. A shared library needs a publishing owner, a version
policy and sign-off from both release owners before either build can consume it.
