# Access rules

`access-rules.json` lists the rules. A request is denied when any matching rule denies it, allowed
when no rule denies it and one allows it, and denied when no rule matches.

`deny-secrets` and `deny-contractor-payroll` are required: the gateway refuses to start without
them.
