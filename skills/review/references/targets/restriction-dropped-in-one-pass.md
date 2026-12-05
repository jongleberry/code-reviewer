---
name: restriction-dropped-in-one-pass
when: The change lets a rule, guard or restriction be skipped, shadowed, disabled or removed in one path, such as a dry run, a flag or a config list of names. Not when it only adds a restriction or edits docs, tests or messages.
---

The change lets a restricting rule be skipped in one path (a dry run, shadow mode, a disable list). Find the path that still enforces and what decides its outcome once the rule is gone: a stricter-wins or first-match rule can let a broader permissive rule decide, and a guard that runs before the skip never sees the policy that is actually enforced. Claim to test: removing any restricting rule from the enforcing pass, by name, never makes its outcome more permissive.
