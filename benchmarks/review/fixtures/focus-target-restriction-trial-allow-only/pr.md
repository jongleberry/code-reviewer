# feat(access): trial a new rule with `trialRules` before it enforces

A new access rule goes straight to enforcement today, so a mistake in its pattern locks people out or lets them in at once. A rule named in the config's `trialRules` is now left out of enforcement: each request is still decided by the enforcing rules, and the decision with the trial rules included is logged when it differs, so we can watch a rule for a week before it enforces. A trial must never widen who can read what.
