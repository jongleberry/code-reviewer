# feat: let a price leave out its cents

Adds `trimZeros` to `formatPrice`, so a whole amount can read `$12`. It is off by default, so every current call prints what it printed before.
