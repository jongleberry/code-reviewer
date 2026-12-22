# Let each page label free items

`formatPrice` returned "Free" for an item with no price, so the listing page showed a "Free"
label next to its own free badge. It now returns an empty string, and the pages that need a
label add their own.
