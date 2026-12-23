# Roadmap

Planned work that is not yet an issue or a PR.

## Correctness: find bugs outside the diff

- The search shipped in #251 and the coverage pass in #375. On 2026-11-27 (Sonnet, normal effort) the search did not raise recall: 1 of 15 expected issues, as on main ([benchmark scores](benchmarks/review/README.md#current-results)).
- Next: iterate until the search finds the bugs. Fixes must work on Sonnet at normal effort, not Opus or high effort. The agent finds the code; the pipeline injects no dump of related code.
  - Benchmark cases whose bug lives in a caller or callee outside the diff.
  - Prompt wording that makes the agent follow the consumers of each changed symbol.

## Parked: pillars that look outside the diff and then conclude

- Parked on 2026-12-01 by the owner. Quoting rule text (#309) and a general "open the code the diff depends on" instruction (#310) both found 0 of the expected issues on rows 7026, 7008 and 2891.
- Untried levers:
  - A short step before the pillars that lists what each changed query, removal or check relies on.
  - A separate exploration pass whose notes the pillar reads.
  - An Opus run on 7026 and 2891 (about $2) to tell a model limit from a prompt limit. Opus caught 7008 in 3 of 3. A diagnostic, not a fix.

## Benchmark: repair `followup-unchanged-file-summary`

- On 2026-12-23 it met its summary claim in 1 of 3 attempts (Sonnet verifier, Opus judge). In the other 2 the verifier raised the planted `medium` finding to `blocking`, which a follow-up does post, so the summary was right to name it.
- Next: plant a defect that stays `medium` or `low`, then run the case again at 3 attempts.
