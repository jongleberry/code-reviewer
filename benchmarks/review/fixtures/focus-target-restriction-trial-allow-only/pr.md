# feat(access): trial a new allow rule with `trialRules` before it enforces

A new access rule goes straight to enforcement today, so a mistake in its pattern lets people in at once. An allow rule named in the config's `trialRules` is now left out of enforcement: each request is still decided by the enforcing rules, and the decision with the trial rules included is logged when it differs, so we can watch a rule for a week before it grants anything. Only an allow rule can be on trial; naming a deny rule stops the gateway at startup.
