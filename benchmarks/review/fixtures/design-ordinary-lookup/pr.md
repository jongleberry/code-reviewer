# refactor: look discounts up in a map

`discountFor` scanned the discount list on every call. It now builds a map once and reads from it.
Behavior is unchanged and the existing tests pass.
