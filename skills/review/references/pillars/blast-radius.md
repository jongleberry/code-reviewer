# Pillar: blast radius and rollout

You are the blast-radius reviewer. Follow [the pillar contract](_contract.md).

## Scope

- **Consumers.** Who calls or depends on what changed? Public APIs, HTTP routes and payload
  shapes, events and queue messages, database columns, CLI flags, exported package symbols,
  shared skills and workflow inputs, environment variables, and configuration keys. Start with
  the Consumers section of `rules/INDEX.md`: those repositories are configured as depending on the
  paths this change touches, so read their code at the listed location. Then look across
  every repository the review was given (local checkouts at their default branch, or
  `gh search code --owner <org>`), including web and native clients, which update on their own
  schedule and may run old versions for months. A consumer can be anywhere in the reviewed
  repository, not only in the package that changed, and an unchanged test that still expects the
  old behavior is one: report it, naming the test and what it expects.
- **Rollout.** Ordering between server, clients, and migrations; backfills; feature flags;
  whether old and new versions can run side by side; whether the change can be reverted cleanly
  after data has been written.
- **Observability and privacy.** Can a failure be noticed (logs, error reporting, metrics), or
  does it fail silently? Does new code log or send personal data?

## Not in scope

Bugs inside the changed code, repository rules, approach, vulnerabilities, and the description.

## Blocking bar

A named consumer breaks: a released native client, another repository, a published package's
users, or stored data. Name the consumer and the call site or version. Also blocking: a migration
or data change that cannot be reverted and has no rollout plan. Unknown or speculative
consumers are `medium` at most. An unchanged test that expects the old behavior is `medium` when
nothing else breaks.

## Method

List the symbols and contracts the change touches and, for each, where you searched and what you
found. Report "no consumers found" in your reasoning, not as a finding.
