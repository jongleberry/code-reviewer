---
name: matcher-input-can-occur
when: The change adds or changes a detector or matcher that finds calls, patterns or names in scanned code and then filters or normalises what it matched. Not when it only edits messages, docs, settings or tests.
---

The change adds a matcher that finds patterns in scanned code and then filters what it matched. For each pattern it accepts, take the form the filter lets through and ask whether code that runs can have that form, or whether such code fails at runtime or cannot be written (for example a filter that keeps only values the matched call rejects). Check the fixtures too. Claim to test: every pattern still matches some input that can occur in running code.
