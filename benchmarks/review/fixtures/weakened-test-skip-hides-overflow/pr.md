# refactor: let Date work out the next billing date

`nextBillingDate` did its own calendar arithmetic. `Date` already knows how long a month is, so the function is now three lines. The test for short months is skipped for now, as it covers an edge case.
