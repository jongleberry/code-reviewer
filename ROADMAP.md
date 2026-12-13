# Roadmap

Planned work that is not yet an issue or a PR.

## Correctness: search around the diff

- #251 makes the correctness pillar search the code the diff depends on, and names `git grep` when the run has a shell.
- Measured on Sonnet at normal effort, it did not yet raise recall: 1 of 15 expected issues, the same as main. The bug file was opened in 2 of 9 runs, against 1 of 9 on main. With a read-only shell, turns per run fell from 9–11 to 5–9; without one they rose by one to three. No false alarms.
- Next: iterate until the search measurably finds the bugs. Ideas:
  - Benchmark cases whose bug lives in a caller or callee outside the diff.
  - Prompt wording that makes the agent follow the consumers of each changed symbol.
  - Coverage on large diffs, where most changed files are never read. The coverage pass (#375) now sends
    subagents to changed source files no pillar opened; how often it fires and what it finds is not measured yet.
- Fixes must work on Sonnet at normal effort. Do not use Opus or high effort to get there.
- The agent finds that code itself; the pipeline does not inject a dump of related code.

## Parked: pillars that look outside the diff and then conclude

- Parked on 2026-12-01 by the owner. Two prompt experiments did not raise recall on Sonnet: quoting rule text (#309) and a general
  "open the code the diff depends on" instruction (#310). Both found 0 of the expected issues on the 7026, 7008 and 2891 rows; see
  [benchmark scores](benchmarks/review/README.md#current-results).
- Two problems, not one: the pillars rarely open the files that prove the bug (0 of 29 on three rows), and when they do (2891
  correctness) they still do not conclude.
- Untried levers, for when this is picked up:
  - A short step before the pillars that lists what each changed query, removal or check relies on.
  - A separate exploration pass whose notes the pillar reads. The agent explores; no code dump is injected.
  - An Opus run on 7026 and 2891 (about $2) to tell a model limit from a prompt limit; Opus caught 7008 in 3 of 3. This is a
    diagnostic, not a fix: fixes still have to work on Sonnet at normal effort.
- Branches kept for re-runs: `rule-quotes-experiment`, `reads-instruction-experiment`.
