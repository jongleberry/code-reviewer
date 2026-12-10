# Access rules

`access-rules.json` lists the rules. A request is denied when any matching rule denies it, allowed
when no rule denies it and one allows it, and denied when no rule matches.

`deny-secrets` and `deny-contractor-payroll` are required: the gateway refuses to start without
them.

## Trying a rule before it enforces

List an allow rule's name in `trialRules` in `gateway.config.json` to watch it before it enforces.
A rule on trial grants nothing; when including it would change a decision, the gateway logs
`access trial differs` with both answers. Only an allow rule can be on trial: the gateway refuses to
start when `trialRules` names a deny rule, since leaving a deny rule out would widen access. The
rules that are not on trial enforce exactly as before.
