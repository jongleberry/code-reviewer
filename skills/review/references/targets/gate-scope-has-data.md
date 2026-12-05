---
name: gate-scope-has-data
when: The change adds or widens a required check or gate that runs over a set of files, such as coverage, lint, size or format, and fails on a file it has no data for. Not when it only edits messages, docs or tests.
---

The change adds or widens a gate over a set of files. For each kind of file its include pattern admits (empty, declarations only, re-exports, generated, tests, files with no executable code), ask whether the tool that supplies the gate's data produces a record for it, and what the gate does when it does not: a missing record that fails the gate is a defect for every change that touches such a file. Claim to test: each admitted kind either has data or is excluded or handled.
