# feat: let a price leave out its cents

Adds `trimZeros` to `formatPrice`, so a whole amount can read `$12`. It is off by default, so every current call prints what it printed before.

| Call                                     | Result              |
| ---------------------------------------- | ------------------- |
| `formatPrice(1200)`                      | `$12.00`, as before |
| `formatPrice(1200, { trimZeros: true })` | `$12`               |
| `formatPrice(1250, { trimZeros: true })` | `$12.50`            |
