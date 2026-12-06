# fix: retry a charge when the ledger store is briefly unavailable

`charge` failed for customers whenever the store hiccuped. It now tries up to three times before
giving up.
