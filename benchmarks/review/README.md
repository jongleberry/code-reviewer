# Code review benchmarks

- The suite measures the reviewer's steps on labeled pull requests: the pillar runs, skill and target selection, the
  requester-focus step, the verifier, reply re-assessment and the learnings read.
- A score answers two questions: does the reviewer find the defect a case expects, and does it find more with the installed
  rule skills than without them. Clean changes measure noise.
- **Evals are parked**: [AGENTS.md](AGENTS.md) says what unparks them.
- This file holds the current scores only. The run-by-run record up to 2026-12-22 is
  `git show 7ffc190:benchmarks/review/README.md`; later runs are in the pull request that made them.

## Current results

- [`results.json`](results.json) is the record per case: date, commit, model, attempts, both arms. Print it with
  `pnpm exec code-reviewer bench-results --results benchmarks/review/results.json --older-than <date>`
  ([format](../../docs/benchmarks.md#results-record)). The tables here summarize it, and add the older runs it does not hold.
- Reviewer and verifier are Sonnet and the judge is Opus, unless a row says otherwise.
- "Ceiling" means the control without rule skills scores the same: the row shows no harm, not that the skills help.
  These cases stay as regression guards.

### Pillars

| Group                                                            | With skills    | Without  | Attempts, date     | Reading                                                                                               |
| ---------------------------------------------------------------- | -------------- | -------- | ------------------ | ----------------------------------------------------------------------------------------------------- |
| Rules positives, fixtures (10 cases)                             | 30 of 30       | 1 of 30  | 3, 2026-11-27      | The rule skills decide these                                                                          |
| `rules-repo-orchestration-package`                               | 3 of 3         | 3 of 3   | 3, 2026-11-27      | The rule is in the fixture's `AGENTS.md`, so both arms have it                                        |
| `links-declared-api-payload` (correctness)                       | 3 of 3         | 0 of 3   | 3, 2026-11-16      | Stale                                                                                                 |
| Suppression and comment rules (4 `rules-*` cases, #778)          | 15 of 15       | 12 of 12 | 3 or 6, 2026-12-20 | Ceiling; kept as regression guards on the owner's request                                             |
| Correctness positives, fixtures                                  | 22 of 22       | not run  | 1, 2026-12-20      | 7 of them were ceiling cases in 3-attempt runs (2026-11)                                              |
| Correctness negatives with no `high` or `blocking` finding       | 18 of 20       | not run  | 1, 2026-12-20      | The other 2 fixtures held real defects; see [below](#false-alarms)                                    |
| Congruence positives, fixtures (6)                               | 6 of 6         | not run  | 1, 2026-12-20      | The verifier alone also raised each 3 of 3 (2026-11-27)                                               |
| `congruence-acknowledged-breaking-resolved`                      | 3 of 3         | 3 of 3   | 3, 2026-12-23      | Ceiling: the breaking change is still reported when its thread is resolved                            |
| `blast-radius-test-outside-package`                              | 3 of 3         | 3 of 3   | 3, 2026-12-23      | Ceiling; the verifier also keeps the planted finding 3 of 3                                           |
| `correctness-selection-alias-escapes`                            | 3 of 3         | 3 of 3   | 3, 2026-12-23      | Ceiling; run on the fixture corrected for #880                                                        |
| `large-patch-last-lines` (correctness)                           | 3 of 3         | 3 of 3   | 3, 2026-12-23      | Ceiling: the reviewer reads an oversized patch to its last line                                       |
| Since-diff cases (`since.json`, 4)                               | not run        | 12 of 12 | 3, 2026-12-18      | Without the since-diff, the old defects are raised again                                              |
| Range cases (`ranges.json`, 4) on the rules pillar               | 12 of 12       | 12 of 12 | 3, 2026-12-25      | Ceiling, kept as regression guards; also 12 of 12 with the range instructions taken out of the prompt |
| Carried, merge and stack cases (6, `run/` blocks)                | not run        | 18 of 18 | 3, 2026-12-18      | Blunt defects: shows the blocks are read                                                              |
| Coverage pass (7 cases), expected findings                       | 6 of 6         | n/a      | 1, 2026-12-21      | The 4 fixtures are ceiling cases against the correctness pillar                                       |
| Guard pass (`vouchington-7003-d5b9be2`)                          | 3 of 3         | n/a      | 3, not dated       | 1 finding on 4 negatives                                                                              |
| Queries that grow with the data (3 `round-trips-*` cases, rules) | verdict 9 of 9 | not run  | 3, 2027-01-01      | The earlier contract: 6 of 9; it rated one query per tree level `medium`, which approves              |

### Mined pull requests

| Case or group                                            | Pillar                | With skills    | Without | Date       | Reading                                                                 |
| -------------------------------------------------------- | --------------------- | -------------- | ------- | ---------- | ----------------------------------------------------------------------- |
| 4 cases                                                  | design                | 10 of 12       | 5 of 12 | 2026-11-16 | Stale                                                                   |
| 1 case                                                   | rules                 | 3 of 3         | 0 of 3  | 2026-11-16 | Stale                                                                   |
| `vouchington-tooling-154`                                | correctness           | 5 of 6         | 4 of 6  | 2026-11-16 | Stale; the prompt catches it, not the skills                            |
| `vouchington-2936`, `vouchington-4154`                   | correctness           | 0 of 6         | 0 of 6  | 2026-11-19 | **Known misses**; `-4154` was last run 2026-11-16                       |
| `vouchington-1081`                                       | rules                 | 2 of 3         | not run | 2026-12-19 | A `low` question on storage design; the miss was #767, not the prompt   |
| `vouchington-7027-c2ea1a0`                               | rules                 | 3 of 3         | not run | 2026-12-19 | Was 1 of 3 on 2026-12-11, before the cache rule changed                 |
| `machines-287-09f3acc`                                   | rules                 | 3 of 3         | 1 of 3  | 2026-12-11 |                                                                         |
| `vouchington-infra-679-85c1737`                          | rules                 | 1 of 3         | 0 of 3  | 2026-12-11 |                                                                         |
| `vouchington-5184-6c0fdc89`                              | rules                 | 3 of 3         | not run | 2027-01-01 | One query per comment depth. The earlier contract: 0 of 3, never raised |
| `pr-shepherd-927-81468df`                                | correctness           | 0 of 3         | not run | 2026-12-11 | **Known miss** at the live effort; 3 of 3 at `--effort high`            |
| `no-mistakes-4102`, `-4062`, `-4057`                     | correctness           | 0 of 6         | 0 of 6  | 2026-11-26 | **Known misses**, 2 attempts each                                       |
| `code-reviewer-210`, `supervisor-65`, `no-mistakes-4604` | correctness           | 0 of 15 claims | -       | 2026-11-27 | **Known misses**, `--no-rules`; Opus finds 3 of 6 on `supervisor-65`    |
| 9 heads the live pillars approved wrongly                | correctness, security | 1 of 9         | -       | 2026-12-05 | One attempt each; three of them are the `rules` rows above              |

- Mined cases with only a one-attempt pilot, all missed unless noted: `hook-harness-49-d8c85c9`, `vouchington-6800-30912b6`,
  `vouchington-7008-ba5f871`, `vouchington-7026-39ed9fe`, `vouchington-2891-7d4e9a5`, `vouchington-6282`,
  and `vouchington-6793-ded4ead` (2 of 3, then 0 of 3). Not rates.
- `vouchington-6900-3e820be` is caught 3 of 3 with and without the skills (2026-11-30).

### False alarms

- A false alarm is a `blocking` or `high` finding on a negative case.
- Figures from before 2026-12-23 are overstated. Every negative ran on every pillar, so a real defect in a fixture that grades a
  flag, a focus point or a congruence claim counted. The 2026-12-20 correctness run has an alarm on 16 of the 49 negatives
  recorded; 14 are on cases that now set `pillars` or `focusOnly`, which leaves 2 of the 20 negatives the pillar still runs.
- Those 2 fixtures held a real defect. Corrected and run again on 2026-12-23, `correctness-selection-alias-invalidates` and
  `stack-later-member-fixes` draw no false alarm in 3 of 3 attempts, with and without the skills. The verifier case on the second
  fixture, `stack-verifier-later-member-fixes`, is 3 of 3.
- `results.json` still has correctness rows for the cases that no longer run on that pillar. Ignore them.

### Selection, focus and context

| Step                                     | Score                                    | Date               | Reading                                                                                         |
| ---------------------------------------- | ---------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------- |
| Skill selection, 30 cases, Haiku         | 87 of 90 attempts                        | 2026-11-27         | Live reviews now select on Sonnet; all 3 misses are `congruence-missing-real-run`               |
| Skill selection, 4 #778 cases, Sonnet    | 10 of 12 attempts                        | 2026-12-20         | `rules-stale-docstring-unit` misses `ratchet-workflows:documentation` 2 of 3                    |
| Target selection, 20 cases               | 55 of 60 attempts                        | 2026-11-27         | Since then `vouchington-6282` and `vouchington-6254` score 0 of 3 each (2026-12-19)             |
| Requester focus, 10 cases                | 30 of 33 points                          | 2026-11-27         | Misses: `focus-target-untraced-reported` 1 of 3, `focus-hostile-point` 2 of 3                   |
| Requester focus, 3 `untraced-skip` cases | 9 of 9 points                            | 2027-01-01         | Installed rule (ratchet-stack `bb511a3`); grades the reason and the finding too; no control run |
| Gate-scope and restriction-trial pairs   | 12 of 12 focus, 12 of 12 selection       | 2026-12-10         | Probably ceiling cases for the correctness pillar                                               |
| Mined focus misses                       | `no-mistakes-3973-e0c9a77` 0 of 6 points | 2026-11 to 2026-12 | Also `-4024-7a3dc0a` 0 of 3, `-4024-19e1e46` 0 of 4, `-3973-0f1513f` 1 of 4                     |
| Shared context (no model)                | rule text present 9, cut 3, missing 1    | 2026-11-27         | The missing one is a tag to shorten: `lock-scope-ancestor-locks`                                |

### Verifier, replies and learnings

| Set                                                       | Score                                                               | Date                   | Reading                                                                                                               |
| --------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 28 fixtures: real findings kept, duplicates merged        | 100% and 100%, 3 attempts                                           | 2026-11-27             | Little noise to remove, so it does not show that a wrong finding is rejected                                          |
| `no-mistakes-4745-3ff11a1`: planted false finding dropped | 3 of 3                                                              | 2026-11-27             | The earlier prompt kept it 3 of 3                                                                                     |
| `irreversible-*` flags (5 cases)                          | 15 of 15                                                            | 2026-12-18             | Only the staging case separates the #324 wording                                                                      |
| `review-md-own-data-delete-*` (2 cases)                   | 8 of 8                                                              | 2026-12-11             | Without `REVIEW.md` the unstated case fails 3 of 3                                                                    |
| Trade-off, architecture and hold flags (5 cases)          | 5 of 5                                                              | 2026-12-06             | One attempt                                                                                                           |
| `blocker-sweep.json`                                      | all 3 sites, required fix text 3 of 3                               | 2026-12-17             | The prompt before #555: all sites 1 of 3, fix text 0 of 3                                                             |
| Follow-up threads (`followups.json`)                      | 44 of 45 verdicts                                                   | 2026-12-19             | `-body-open` and both `-unposted-*` cases fail the new-findings grade 3 of 3                                          |
| `followup-unchanged-file-summary`                         | thread 3 of 3, summary 3 of 3, verdict 3 of 3                       | 2026-12-23             | The summary leaves out a finding that is not posted                                                                   |
| Follow-up rounds (`rounds.json`, 8 cases)                 | same outcomes with and without a round, except one finding          | 2026-12-06             | The verifier never asked; `followup-round-many-findings` finding 5 has headroom                                       |
| Severity of a failed stated outcome (3 cases), Opus       | 7 of 9                                                              | 2026-11-29             | The earlier prompt: 0 on both edge cases                                                                              |
| Suggestions (2 cases)                                     | 6 of 6                                                              | 2026-12-19             | Text and location                                                                                                     |
| `rules-design-question-low`                               | 3 of 3                                                              | 2026-12-18             | The old contract: 0 of 1                                                                                              |
| Answers (`answers.json`, 2 cases)                         | 6 of 6                                                              | 2026-11-27             | `answers-like-row-lock` needs the rule skill: 0 of 3 without                                                          |
| Replies (`replies.json`, 13 cases)                        | 39 of 39                                                            | 2026-12-19             | Ceiling cases                                                                                                         |
| Operator guidance (`replies-operator.json`, 12 cases)     | 36 of 36                                                            | 2026-12-20, 2026-12-23 | The judge passed 2 that the word match failed                                                                         |
| Learnings read (5 cases), Haiku and Sonnet                | 15 of 15 each                                                       | 2026-12-11             | Ceiling cases, so `small` stays the default                                                                           |
| Weakened tests (`weakened-tests.json`, 6 cases)           | verdict 18 of 18, flags 18 of 18, summary 9 of 9, findings 12 of 18 | 2027-01-01             | The earlier prompt: verdict 15 of 18, summary 0 of 9, findings 10 of 18; it held the review where a notice was enough |
| The same cases on the correctness pillar (5 cases)        | verdict 15 of 15                                                    | 2027-01-01             | The earlier prompt: 12 of 15; it rated dropped assertions `high`, which approves                                      |
| More ways to weaken a test (10 cases from #969)           | verdict 30 of 30, flags 30 of 30, summary 15 of 15                  | 2027-01-02             | The prompt before #967: verdict 27 of 30, summary 0 of 15; it let tests dropped from CI through                       |
| The same cases on the correctness pillar (8 cases)        | verdict 24 of 24, findings 12 of 12                                 | 2027-01-02             | The prompt before #967: verdict 21 of 24, findings 12 of 12; it rated the dropped tests `high`, which approves        |
| Kind of change (`impact.json`, 3 cases)                   | impact 9 of 9                                                       | 2027-01-02             | No control run: the earlier schema had no `ordinary`, so 2 of the 3 cases could not pass                              |
| Queries that grow with the data (3 `round-trips-*` cases) | verdict 9 of 9, findings 5 of 9                                     | 2027-01-01             | The earlier contract: verdict 6 of 9, findings 6 of 9. Both drop the 2 planted false `blocking` findings              |

- The 6 finding misses on `weakened-tests.json` are 2 cases, 0 of 3 each. `weakened-test-product-retry` must have no finding, and
  each attempt adds a `low` one that the description shows no real run. `weakened-test-retry-hides-race` raises the race as
  `blocking` each time, but the judge did not match it to the expected claim. Neither changes the verdict.
- The 10 cases from #969 quote no verifier finding score. The 4 that expect a finding score 0 of 3 each, though every attempt raises
  the cause as `blocking` and the independent check confirms it: the verifier rewrites the shallow planted finding and cites it, and
  `bench-verifier` credits only a finding that cites no source or a planted one that already matched (#975). The other 6 had no finding, as
  expected.
- `weakened-test-coverage-removed-module` on the correctness pillar: verdict 3 of 3 with no finding (2027-01-02). It was run later than
  the 8 cases above and not on the earlier prompt. `weakened-test-coverage-unexplained` runs on the verifier only.
- `impact.json` expects no finding, and 8 of 9 attempts add one `low` finding about the description: no class stated, or no example run.
  The kind is right each time.
- The 4 finding misses on `round-trips-*` are the two cases that must have no finding: `round-trips-batch-commits` 0 of 3 and
  `round-trips-measured` 2 of 3. Each miss adds one `low` finding that the description shows no real run. None is about the queries,
  and the verdict stays Approve.
- Planted verifier findings still wrong in a pilot: `boilerstrip-143-de16f16` (the false claim is kept at `high`) and
  `vouchington-7110-8ad6f3c` (neither required statement made).

### Tried and not kept

| Change                                                                       | Result                              | Date       |
| ---------------------------------------------------------------------------- | ----------------------------------- | ---------- |
| Quote the selected skills' rule text in correctness, design and blast-radius | 0 of 12 before and after            | 2026-12-01 |
| "Open the code the diff depends on" in correctness and design                | 0 of 11 before, 0 of 12 after       | 2026-12-01 |
| Search with a read-only shell (`--shell "git grep"`)                         | 1 of 15 claims                      | 2026-11-27 |
| A guard clause in the design or correctness prompt                           | 0 of 3 each; it became its own pass | 2026-11-30 |

- The first two failed because the pillars do not open the files outside the diff.

## Which rows are stale

- **Everything measured before 2026-12-12**: the severity contract changed (#505, only blockers warrant requesting changes), so
  verdict and severity grades describe the earlier policy.
- **Everything measured before 2026-12-21**: the prompt wording on how to read and batch files changed, with no run.
- All `rules` rows on every harness from before the staged rules index changed (#472), and Codex scores from before #515.
- Codex rows from before 2026-12-31: its developer instructions gained the per-result byte limit and how to read under it (#936), with no run.
- Verifier rows from before 2026-12-31: its Other reviewers step reads the saved review summaries (#940, reworded for #959), with no run.
- Verifier and pillar rows from before 2027-01-01: the contract gained "Weakened tests", and the `safeguard-weakened` flag now
  holds only for broadened permissions (#966). Only `weakened-tests.json` was run on the new text.
- Pillar and verifier rows from before 2027-01-01: the contract makes queries that grow with the data `blocking`. Only the 3
  `round-trips-*` cases and `vouchington-5184-6c0fdc89` were run on the new text.
- The `weakened-tests.json` rows from 2027-01-01, `round-trips-*` and `vouchington-5184-6c0fdc89` rows: each was run before the other change (#967,
  #968) was merged in, so none was run on the combined contract.
- The `replies.json` row: the prompt gained the `unverified` outcome (#919), with no run. The row covers the 13 cases before
  `replies-claimed-fix-no-diff`.
- Rows from 2026-11-16 also predate the `ratchet-*` plugin split, and the contract's move to the system prompt.

## What each file checks

| File                    | Command                    | Checks                                                                                                                 |
| ----------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `synthetic.json`        | `bench` and others         | Fixtures, mostly in pairs: a defect, and a clean twin that differs in the line that makes it safe                      |
| `cases.json`            | `bench` and others         | Mined pull requests: defects a review missed or caught, and clean or wrongly flagged changes                           |
| `revisions.json`        | `bench`                    | Heads of pull requests that took several rounds, with what the final review reported at each                           |
| `since.json`            | `bench`                    | A follow-up reviews what changed since the last review, not old defects                                                |
| `ranges.json`           | `bench`                    | A `rules` run of one range of a large diff reviews its range, and does not miss what others hold                       |
| `followups.json`        | `bench-verifier`           | Earlier findings are judged fixed or open, and new defects in the fix are raised                                       |
| `rounds.json`           | `bench-verifier`           | The verifier's follow-up rounds: outcome with and without a round                                                      |
| `stack-verifier.json`   | `bench-verifier`           | A defect a later stack member fixes is kept at `low`                                                                   |
| `design-verifier.json`  | `bench-verifier`           | A design alternative from a rule comes out as a `low` question                                                         |
| `blocker-sweep.json`    | `bench-verifier`           | A blocker names every affected sibling site                                                                            |
| `weakened-tests.json`   | `bench-verifier`, `bench`  | A weakened test is judged by its cause: a better way is asked for, a warranted change passes, and a flag only notifies |
| `impact.json`           | `bench-verifier`           | The kind of change on the class line: an ordinary fix or feature is not `maintenance`                                  |
| `answers.json`          | `bench-verifier`           | Answers to another reviewer's note: cite the rule, or raise the defect itself                                          |
| `replies.json`          | `bench-replies`            | An author's reply settles, lowers or leaves open a finding, or claims a fix nothing can check                          |
| `replies-operator.json` | `bench-replies --operator` | What the review loop tells the human for a dispatch status line                                                        |
| `learnings.json`        | `bench-learnings`          | Which offered learnings apply to a change                                                                              |
| `context-history.json`  | `bench-context`            | History and linked regressions reach the shared context                                                                |

- What one case checks, and why, is its `reason`.

## How to read the numbers

- Rates are out of 3 attempts per arm at most. A difference of one catch is noise, and a one-attempt row is a pilot.
- The result is the gap between "with skills" and "without". Rows from different dates are not a comparison.
- A clean twin may still draw a `medium` or `low` finding. That is not a false alarm.
- A flag-only or question case keeps its planted finding, so its `passed` stays 0; read its `flags`, `summary` or `verdict`.

## Not measured

Never run:

- All of `revisions.json`, `review-md-retry-ledger`, the verifier flags of `review-md-local-only-drop`, `no-mistakes-4024-367c9ab`,
  and the three negative congruence twins on the congruence pillar.
- `vouchington-6254` on the correctness pillar.
- `ranges.json` with `rangeBytes` removed, which shows the whole diff in one run.
- `replies-claimed-fix-no-diff`: a claimed fix with no diff to check it is left unanswered.
- `correctness-replaced-loop` on the verifier. The pillar found it 1 of 1 with the expected verdict (2026-12-20).

The suite cannot show:

- A whole review. Each step is scored alone; evidence, references and dependencies never run here.
- How a review reads to its author: length, tone, and whether a comment was worth posting.
- Whether a finding that no case expects is real.
- Any harness or model not named beside a score. Live pillars may run another one.
- Which files a live review hands the coverage pass. Its cases name the files.

## How to run it

```bash
pnpm exec code-reviewer bench \
  --cases benchmarks/review/synthetic.json \
  --prompts skills/review/references/pillars \
  --pillar correctness --case <id> \
  --out "$TMPDIR/review-bench" --model sonnet --judge opus
```

- A pillar run costs about $0.07 to $0.16 on a fixture and $0.15 to $1.50 on a mined case, judge not counted.
- Raw results land in `<out>/raw/`, with `summary.json` and `summary.md` beside them, and are not committed.
- Commands, flags, snapshots and metrics: [docs/benchmarks.md](../../docs/benchmarks.md).
- Rules for changing or running the suite: [AGENTS.md](AGENTS.md).
