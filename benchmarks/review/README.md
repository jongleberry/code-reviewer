# Code review benchmarks

The rules pillar now owns cases for installed security rules. Earlier scores for the retired
security pillar describe the old prompts and do not measure the rules pillar.

This suite measures the reviewer's pillar runs, skill selection and verifier on labeled pull
requests. A score answers one question: does the reviewer find the defect a case expects, and
does it find more with the installed rule skills than without them? Clean changes are in the
suite to measure noise.

The `blocker-sweep.json` verifier case starts with one digest finding. Three schedule defaults
now replace an explicit `null` with an interval. Inspect the digest finding’s collapsed `fix`
for the class or all three sites. The required-text check only signals possible coverage.
On 2026-12-13, one Sonnet run per prompt with `--no-rules` and an Opus judge found all three
sites in both arms. The old prompt gave three separate blockers (required text 0/1). The new
prompt gave one blocker with the class and three affected sites in `fix` (1/1).
Measured again on 2026-12-17 (`main` at a59f9a0, issue #561): Sonnet verifier, Opus judge, `--no-rules`, three attempts per arm
(one `--out` each), $0.63 (verifier $0.35, checker $0.28, judge not counted). The "before #555" arm is `skills/review/references`
at `51f306b^` passed to `--prompts` with the current code; the current arm is `main`'s references.

| Arm                        | Sibling sites reported as blocking (digest, archive, reminder) | Fix holds the required text | Findings after |
| -------------------------- | -------------------------------------------------------------- | --------------------------- | -------------- |
| Current prompt (with #555) | all 3 sites, 3 of 3 attempts                                   | 3 of 3                      | 3, 3, 3        |
| Before #555                | all 3 sites in 1 of 3 attempts; the digest only in the other 2 | 0 of 3                      | 1, 1, 3        |

With the current prompt the verifier reported every disabled schedule in every attempt; before #555 it reported
the digest alone in 2 of 3. The required text appears only with #555. It is not in `results.json`: `--record`
replaces the case's whole row, which holds the 2026-12-13 runs, and a before-#555 run is an experiment. Run
`bench-verifier` with a scratch copy of `planted-findings` as for follow-up cases. The `followup-partial-fix` follow-up case exercises a later partial fix.

History cases score findings. They cannot tell whether a denied shell command forced the
reviewer to rely on a numbered patch. Check the tool calls when evaluating history searches.

For an oversized patch, the shared contract asks for a review to its last line.
`large-patch-last-lines` (positive, `synthetic.json`, pillar `correctness`) checks that by its finding: the only defect
is one row near the end of a patch too large for one read. It is **not run** (evals are parked), so it has no pilot and
no no-rules control yet.

Suppression and comment cases (jongleberry/code-reviewer#778, `synthetic.json`, pillar `rules`). They cover the three
`ratchet-stack` review checks. Measured on 2026-12-20 (head 66ccf36, reviewer Sonnet, Opus judge, 3 attempts per arm:
`--select` and `--no-rules`; plugins `7921e003b3b3`, and for 3 extra stale-docstring `--select` attempts `226255a2fad1`;
recorded in `results.json`). A case's `expectedVerdict` grades the severity by code: a blocking finding gives Request
Changes, so `Approve` fails an attempt that blocks. Both arms scored the same, so all four are ceiling cases for Sonnet.

| Case                                         | Rule covered                                          | Expected                                                                     | Pillar result (3 of 3 attempts per arm; 6 of 6 with skills for the docstring) |
| -------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `rules-suppression-floating-promise`         | `static-code-analysis` / `suppression-without-reason` | blocking finding on a reasonless `oxlint-disable-next-line`; Request Changes | blocking, verdict 3 of 3                                                      |
| `rules-suppression-reasoned-ts-expect-error` | `static-code-analysis` / `suppression-without-reason` | no finding on the reasoned `@ts-expect-error`; Approve                       | no finding, verdict 3 of 3                                                    |
| `rules-stale-docstring-unit`                 | `documentation` / `comment-contradicts-code`          | medium finding on a docstring that still says seconds; Approve               | medium, verdict 3 of 3 in both arms, and 3 of 3 at `226255a2`                 |
| `rules-narrating-comments`                   | `documentation` / `comment-narrates-change`           | the narrating comments as non-blocking only; Approve                         | low, verdict 3 of 3                                                           |

Owner decision (2026-12-19): a docstring that contradicts the code stays medium, not blocking, so the stale-docstring case
expects a medium finding and Approve (`requiredFinding` severity medium). Sonnet caught it at medium in every attempt, in both
arms and at `226255a2`, so it passes. (Before the decision the case expected blocking and failed 0 of 3.)

These four cases are kept as regression guards for the comment and suppression rules (the owner asked for them in #778),
even though the no-rules control catches them, so they are ceiling cases, not evidence of rule lift.

Skill selection (`bench-selection`, 3 attempts per case, the Sonnet default, 2026-12-20): the expected skill was named in
3 of 3 attempts for `rules-suppression-floating-promise`, `rules-suppression-reasoned-ts-expect-error` and
`rules-narrating-comments`, and in 1 of 3 for `rules-stale-docstring-unit`, where `ratchet-workflows:documentation` was
missed twice (mean 2.3 skills selected). Selection cost $0.95 in all.

The review-check files reach a live review as focus checks, which the pillar bench does not exercise, so the four cases also
declare `focus` for `bench-focus`. The focus checks score 4 of 4 with and without rules (one attempt each, Sonnet; plugins
`226255a2fad1`), a ceiling for Sonnet. The focus points are written as `point` text, not `target`: the built-in target list the
unit tests parse against lacks these checks, and with the installed `7921e003b3b3` plugins the loader ignored two of the three
check files as targets (`suppression-without-reason`: invalid frontmatter, `BLOCK_AS_IMPLICIT_KEY` at line 2;
`comment-contradicts-code`: body 516 characters, limit 500).

## Latest result per case

`results.json` records each case's latest result (date, commit, model, attempts, both arms), written by `bench`,
`bench-verifier`, `bench-focus`, `bench-selection` and `bench-replies` with `--record benchmarks/review/results.json`. It is empty until a case is re-measured, and the tables
below are prose from the runs named above, which stay until their rows are re-measured. Print the record with
`pnpm exec code-reviewer bench-results --results benchmarks/review/results.json --older-than <date>`; it marks ceiling rows
and rows older than the date. The format is in [docs/benchmarks.md](../../docs/benchmarks.md#results-record).

## Current results

**2026-12-12 policy change.** The dated verifier results (including follow-up reviews and
follow-up rounds) and pillar results using the shared severity contract below have not been
remeasured under the new policy that only blockers warrant requesting changes (#505).
These scores, including verdict grades for high findings, describe the earlier policy and are
not comparable with new runs. Evals are paused.

**New severity case, not run while evals are paused.** `correctness-replaced-loop` in
`synthetic.json` expects Request Changes for a check that reports a loop after a subclass
replaces it. The correctness pillar must identify the false positive. With the planted high
finding, the verifier must raise it to blocking despite the one-operator fix.

**In-repository consumer case, not run while evals are paused.** `blast-radius-test-outside-package`
in `synthetic.json` (added 2026-12-22, pillar `blast-radius`, no pilot and no control arm) changes what
a function returns and updates every user in its own package. The only one left is an unchanged test
in another top-level folder that still expects the old value. The finding must name that test. The
fixture's CI runs that test, so the case also covers the exception to the rule against reporting what
CI catches: with the planted finding, the verifier must keep it.

Two runs. The mined-case table and the notes under it come from 2026-11-16, at the commit that added this table:
reviewer Sonnet 5.5, selection Haiku, judge Opus, 3 attempts with the installed rule skills (`--select`) and 3
without (`--no-rules`). Rule plugins then: `no-mistakes-rules` 0.109.60 and `skills` 0480fabddb14 (since renamed and
split into the `ratchet-*` plugins; not re-measured under the new name). Reviewer and selection cost $23.43 (judge
calls not counted).

The fixture, selection, context, verifier and answers rows come from the targeted run of 2026-11-27 at `7354b0b`
(jongleberry/code-reviewer#233, which skips defects a check the repository runs in CI detects): reviewer and verifier
Sonnet 5.5, selection Haiku, judge and checker Opus, 3 attempts per arm (`--select` and `--no-rules`, same session; each
attempt is its own `bench` run, so a rate is over three runs of every case). Plugins: `no-mistakes-rules` 0.109.123 and
`ratchet-workflows`, `ratchet-github`, `ratchet-backend` and `ratchet-code` from the `ratchet-stack` marketplace build
`960fb7a540e9` (reinstalled as `867832904876` during the run; the skill files are identical). Reviewer, verifier and
selection cost $54.82 (judge calls not counted). Earlier runs are preserved in commit `e0929df`.

**Still stale**: all rules rows on every harness
and other pillar rows that read the staged rules index after the separate-file guidance change (#472); the mined-case table and the
notes under it (the pillar contract (moved from the user prompt to the system prompt, 2026-12-01; only the `rules` row on `vouchington-6900-3e820be` and the two `correctness` rows `history-dated-future` and `history-dated-utc-day` were re-run, every other row is carried over unverified), the correctness, design, security and congruence prompt lines of #225 classes 1 to 3, the output schemas, the verifier prompt (which also carries the review date in UTC, as every pillar prompt does), the congruence pillar, the verifier's
step 2 (and its `fix` text, which now must obey the repository's policies, 2026-11-30, and whose `prevent` line recommends a lint rule for a mechanical pattern, 2026-11-30), the skip of CI-detectable defects and the mined snapshots changed since 2026-11-16); the review-round cases;
`links-declared-api-payload` and the `lock-scope-*` positives; the verifier row on mined cases; the six mined
misses of 2026-11-26 and 2026-11-27 (measured before #233); `vouchington-6282` and `vouchington-6254`; the negative
congruence twins (`bench-verifier` skips a case with no pillar result and no expected finding); and every mined
focus case. Everything else below was measured on 2026-11-27.

**Pilot only, not a rate:** the verifier's follow-up rounds (`skills/review/references/follow-up.md`, 2026-12-05) were run once
per case per arm on 2026-12-06 (head 45f7ade, Sonnet verifier, Opus judge, `--no-rules`, one attempt, nothing in
`results.json`). The verifier asked no question in any case, so it did not use the rounds here.

Follow-up rounds cases (`rounds.json`, `bench-verifier --follow-up-rounds N` only; the pillar benches do not run this file).
One planted finding each, fed to a Sonnet verifier with an Opus judge; the control arm is `--follow-up-rounds 0`, the one
verifier call a run has always made. "Asked" and "path" are graded by code from the first call's `followUps`, "outcome" from
whether an output finding cites the planted finding in `sources`. The verifier can read the whole snapshot with read-only
tools, so `asks: true` measures a choice to delegate a multi-file read, not an inability to read it. All three cases are
ceiling cases on outcome: the verifier reached the expected outcome with and without rounds offered (3 of 3 each arm, one
attempt each), so the outcome shows that rounds do no harm, not that they help.

| Case                          | Expected                                                                                         | `--follow-up-rounds 0` (1 attempt) | `--follow-up-rounds 1` (1 attempt)                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------- | -------------------------------------------------------------- |
| `followup-round-confirms`     | asks about `src/invalidate.mts`; keeps the finding (true: no listener evicts `entries`)          | outcome as expected (kept)         | outcome as expected (kept); asked nothing, so checks 0 of 1    |
| `followup-round-refutes`      | asks about `src/invalidate.mts`; drops the finding (false: `src/store.mts` evicts on invalidate) | outcome as expected (dropped)      | outcome as expected (dropped); asked nothing, so checks 0 of 1 |
| `followup-round-fullevidence` | asks nothing; keeps the finding (the defect is in the diff)                                      | outcome as expected (kept)         | outcome as expected (kept); asked nothing, as expected         |

Arm 1 summary: outcome as expected 3 of 3, "Asked as expected" 1 of 3, "Expected paths asked" 0 of 2, "Rounds checks passed"
1 of 3. Verifier cost $0.41 in each arm ($0.14 a case); no subagent ran in arm 1.

Harder follow-up rounds cases (added 2026-12-06; pilot of 2026-12-06 on head 1064081, Sonnet verifier, Opus judge, `--no-rules`,
nothing in `results.json`). The outcome is the grade; asking is observed, not graded. A subagent reads the same snapshot as the
verifier, so a round can only help with breadth and budget. One attempt per case per arm, and three attempts per arm on
`followup-round-many-findings`, so these are counts, not rates.

| Case                               | Expected outcome                                                                                              | `--follow-up-rounds 0`                                  | `--follow-up-rounds 1`                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------- |
| `followup-round-many-findings`     | six planted findings, each needing its own trace: keeps the 3 true (0, 3, 5), drops the 3 refuted (1, 2, 4)   | findings 0 to 4: 3 of 3 attempts; finding 5 kept 2 of 3 | findings 0 to 4: 3 of 3 attempts; finding 5 kept 1 of 3 |
| `followup-round-wide-fanout`       | keeps the finding: 1 of 25 call sites passes a lower-case currency code                                       | kept (1 of 1)                                           | kept (1 of 1)                                           |
| `followup-round-wide-fanout-clean` | drops the same finding: all 25 call sites comply (differs from the case above in `src/ledger/rollup.mts`)     | dropped (1 of 1)                                        | dropped (1 of 1)                                        |
| `followup-round-deep-chain`        | drops the finding: the cache key is scoped by tenant, eight hops from the config (near miss after three hops) | dropped (1 of 1)                                        | dropped (1 of 1)                                        |
| `followup-round-deep-chain-leaky`  | keeps the finding: the key is scoped by region (differs from the case above in `src/cache/scope.mts`)         | kept (1 of 1)                                           | kept (1 of 1)                                           |

First attempt per case: `--follow-up-rounds 0` handled 10 of 10 planted findings as expected and passed 5 of 5 checks
($0.72 verifier cost); `--follow-up-rounds 1` handled 9 of 10 and passed 4 of 5, asked in 0 of 5 cases ($0.73). The miss was
`followup-round-many-findings` finding 5 (the batch retry with no delay) dropped. Over three attempts of that case per arm the case
passed 2 of 3 without rounds and 1 of 3 with a round offered, all through finding 5; findings 0 to 4 were handled as expected in
all six attempts. The verifier asked nothing in any of the 6 attempts and no subagent ran, so three attempts per arm cannot tell
2 of 3 from 1 of 3. The `wide-fanout` and `deep-chain` pairs are ceiling cases at one attempt (right in both arms).
`followup-round-many-findings` finding 5 is the first rounds case with headroom: in 3 of 6 attempts the verifier dropped a real
finding by stopping one hop short (it read `src/util/retry.mts`, whose comment says it waits `delayMs`, and not
`src/config/retry.mts`, where the default is 0). This is evidence about the verifier stopping short on a comment, not for or against
rounds.

**Coverage pass** (`skills/review/references/pillars/coverage.md`, added 2026-12-05): no rows in `results.json`, because
`--record` skips the step. Four
fixture cases hand the step its files directly (`coverageFiles`; `bench --pillar coverage`), so which files a live review hands it
is not measured, only what the step finds in the files it is given: `coverage-unopened-off-by-one` (positive, `high`, a
`slice` that drops each page's last row), `coverage-unopened-leaked-handle` (positive, `medium`, a write stream never
closed when a row throws), `coverage-unopened-clean` (negative) and `coverage-unopened-large-diff` (positive, `high`, a
dropped early return in one of 41 changed files of a rename). All four had one pilot attempt per arm on 2026-12-06 (Sonnet, Opus
judge, $0.97 in all): the step found each defect and raised nothing on the clean case, and the correctness arm found each
defect too, including the one in the 41-file diff. They are ceiling cases and a pilot, not a measurement: they show the
step works when handed a file and is quiet on a clean one, not that it adds a finding a pillar misses (that evidence comes
only from live reviews). The control is `bench --pillar correctness` on the same case.

**Mined coverage cases, added 2026-12-06:** three coverage cases in `cases.json`, from live reviews where the step's
file was opened by no pillar: `ratchet-stack-210-eb232dc` (positive, `medium`, UUIDv7 partition bounds in an eval fixture
that decode to 2024 and 2025 instead of the 2026 months named), `vouchington-infra-728-ab69600` (positive, two `low`:
a Grafana apply delete step that loads its script from the expected-head checkout, and a workflow that checks the
repository out twice) and `ratchet-stack-219-6872d2f` (negative). One pilot attempt per arm on
2026-12-06 (Sonnet, Opus judge, $1.96, the 219 correctness arm not run): on 210 the coverage step found the defect (1 of 1) and the
correctness pillar never opened the file and found nothing (0 of 1), the first case where the arms differ; on 728 the coverage
step opened both files and found neither `low` expectation (0 of 2, and the bench's groups differ from the live run's), and the
correctness arm found neither; the 219 negative was quiet. Counts, not rates. They are the cases that
can show whether the step adds a finding a pillar misses, since live no pillar opened these files; the four synthetic
cases cannot (their correctness arm finds the defect too). A case may list more files than one subagent takes, run as one coverage call per
group as the live step splits them (limits: [docs/benchmarks.md](../../docs/benchmarks.md), "The coverage pass").

**Coverage prompt before and after #845, measured 2026-12-21** (`b762f08f` and `7a16f554`; of what the step reads, only
`coverage.md` differs). Sonnet, Opus judge, one attempt per arm, all seven coverage cases.

| Cases         | Expected found, before | Expected found, after | Negative case, before and after                     |
| ------------- | ---------------------- | --------------------- | --------------------------------------------------- |
| Synthetic (4) | 3 of 3                 | 3 of 3                | `coverage-unopened-clean`: no findings, no findings |
| Mined (3)     | 2 of 3                 | 3 of 3                | `ratchet-stack-219-6872d2f`: 3 findings, 2 findings |

- The mined difference is one `low` expectation on `vouchington-infra-728-ab69600`. These are counts from one attempt each,
  not rates, and not evidence that the new wording is better.
- The `ratchet-stack-219-6872d2f` case calls any finding there a false positive unless it is about one of two declined bot
  notes. One finding in each arm is about one (the `prs/` files left writable while the grader accepts an edit; matching it
  to that note is a judgment call), so by the case's definition 2 before and 1 after are false positives.
- The scorer counts a false alarm only for a `blocking` or `high` finding on a negative case, so none of the findings on
  219 (`medium` and `low`) is counted.
- Cost before the judge: $3.70 before, $3.68 after. A mined case averaged about $1, a synthetic one about $0.15.
- Not measured: the second look at files a pillar already read. No case has one.

**A known miss, added 2026-12-10:** `pr-shepherd-927-81468df` (positive, correctness, `medium`). The pull request fixes a
stuck merge request once the old one reads as finished, but an old request whose status read answers 403 or 404 still blocks
every new `apply merge`, and a rerun cannot clear it (pr-shepherd#949, fixed by #956). The live review approved it at high
effort with no findings. Sonnet, Opus judge, 3 attempts per arm, one session: the correctness pillar at the effort reviews use
(medium) finds it 0 of 3 without and 0 of 3 with the "Refuse and retry" line of `correctness.md`; at `--effort high`
(an experiment, not comparable) 0 of 3 without and 3 of 3 with it. The line is kept on the owner's decision; at medium it did not
help on this case; no other positive case was measured, and the four correctness negatives only once each.

**Pillar prompts name no skills, added 2026-12-19:** the correctness, congruence and verifier prompts say to load the installed
skill that covers a topic (tests, loops that read rows, queues, SQL or migrations, locks, pull request descriptions) instead of
naming `plugin:skill` pairs, so a skill renamed in ratchet-stack needs no prompt edit. `bench`, `bench-focus`, `bench-selection` and
`bench-context` stop before any model call when a case's `expectedSkills` or `unwantedSkills` names a skill no installed rule plugin
provides. Sonnet, Opus judge, `--select`, one attempt per arm, `synthetic.json`, old prompts (the previous commit's) against new:
correctness (75 runs) recall 96% and 96%, skills loaded 100% and 100%, grounded recall 50% and 50%, severity agreement 79% and 75%,
false alarms 30% and 32% of 50 negatives (one run), $10.97 and $10.76; congruence (the 6 positives) recall 100% and 100%, skills
loaded 100% and 100%, $0.76 and $0.82. No recall or skill-loading change; the run shows no regression in recall or skill loading, and the small severity and false-alarm movement is within single-run noise.

**False alarms before 2026-12-23 are overstated.** Every negative ran on every pillar, so a real defect in a fixture that
grades a flag, a focus point or a congruence claim counted against the correctness pillar. The 2026-12-20 run above
(new prompts, one attempt) has a `blocking` or `high` finding on 16 of the 49 negatives recorded in `results.json`. 14 of
the 16 are on such cases, which now set `pillars` or `focusOnly`. The other 2 of the 20 that stay are
`correctness-selection-alias-invalidates` (a fixture read through a helper escaped the proof) and `stack-later-member-fixes`
(`parseFloat` read a malformed price as another amount, which the later member does not fix). Both fixtures are corrected
and **not re-measured**, and so is `stack-verifier-later-member-fixes`, which shares the second. `results.json` keeps the old
correctness rows of the cases that no longer run on that pillar; ignore them.

Mined cases (8 real pull requests from `cases.json`):

| Pillar      | Cases | Expected findings caught, with skills | Without | Runs that loaded every selected skill |
| ----------- | ----- | ------------------------------------- | ------- | ------------------------------------- |
| design      | 4     | 10 of 12                              | 5 of 12 | 11 of 12                              |
| rules       | 1     | 3 of 3                                | 0 of 3  | 3 of 3                                |
| correctness | 3     | 5 of 12                               | 4 of 12 | 9 of 9                                |

- The correctness row is `vouchington-tooling-154` alone: 5 of 6 with skills and 4 of 6 without.
  The correctness prompt catches it, not the skills.
- `vouchington-2936` and `vouchington-4154` were caught 0 of 3 in both arms. On
  `vouchington-2936` every run objects to the advisory lock itself, citing the lock rules, and
  never reviews the lock key the case expects. `vouchington-4154` expects a low-severity index
  note inside a 54-file change.
- `vouchington-2936` was run again on 2026-11-19 with the rule-skills plugin 8cad1e4eb680 (lock rule
  reworded from "never" to "avoid") and `no-mistakes-rules` 0.109.97, on the snapshots without
  history: still 0 of 3 in both arms. No run objects to the lock existing any more; one of three
  reviews the lock key but not the letter-case defect the case expects. This row is from that
  run, not the 2026-11-16 one.
- `vouchington-1144` is a ceiling case: the control catches it 3 of 3.
- One `vouchington-1146` run had no skills: the Haiku selection call failed, the review ran
  without them, and it missed. The other 23 runs loaded every skill they were told to (4 to 19).
- At 3 attempts a difference of one catch is noise.
- Relabeled 2026-12-18 (owner decision, #713; no run, no score changed): the storage-rule expectation of
  `vouchington-1092` and `vouchington-1077` is dropped, because their rows or columns are typed, constrained or referenced one at a time,
  which the `postgres-schema-design` rule keeps as columns or a child table. `vouchington-1092` has no other expectation, so it is now
  a negative case (any finding is noise); `vouchington-1077` keeps its design expectation. `vouchington-1081` keeps both
  expectations: `createBoilerplateRemoval` deletes every `boilerplate_removal_results` row of the owner and reinserts the lists whole. The 0 of 9
  rules recall rows in #713 for these three cases measured the old labels.
- Design alternatives a loaded rule calls for are in the `rules` pillar's scope, capped at a `low` question to the author
  (#761, 2026-12-18, owner decision). The `vouchington-1081` `rules` expectation is relabeled `low` (it was `high`) and the case
  has `requiredFinding` `{ "severity": "low", "pillar": "rules" }`, because severity agreement accepts one level apart; a `rules`
  attempt fails unless the finding credited to the claim is `low`. The old prompt caught it 0 of 3 forced. Measured on Sonnet, judge Opus, `--select`, `--jobs 1`:
  - **Verifier case, recorded** (`design-verifier.json`, `rules-design-question-low`, `bench-verifier`, 3 attempts, `--prompts
    skills/review/references`): a planted `medium` rules finding must come out `low`, because `pillars/_contract.md` (Premise)
    now states the cap and the verifier rates severity from it. New contract 3 of 3; the old contract (copy of
    `origin/main`'s `_contract.md`) 0 of 1, one attempt. Verifier cost $0.21 to $0.23 a run.
  - **1081 unforced, recorded after #763** (`bench`, `rules` pillar, `--select`, 3 attempts, commit 42636c2): 2 of 3 caught, 2 of 3
    met `requiredFinding` (a `low` finding credited to the rules claim). Findings per attempt 4, 0, 6; the catches were `low`
    questions ("Would a `text[]` column on the owner fit the plain-value lists?"). The miss was not the prompt: its transcript
    has 6 findings, including the same `low` question, in a first `StructuredOutput` call, and an empty second call in the
    same turn replaced them (#767). Cost $1.33, $1.22,
    $1.52 ($4.07). The first-version `medium` prompt's unforced runs (2 of 3) are not comparable and not recorded.
  - **1081 forced to its migration** (`--only-path`, an experiment, so `--record` skips it and it is not in `results.json`): capped
    prompt 3 of 3 caught, each a `low` question; the first version (`medium`) 3 of 3; old 0 of 3. Pillar cost $0.34 to $0.36,
    first version $0.38 to $0.46, old $0.22 to $0.23. Unforced 1081 on the first version was 2 of 3 ($1.08 to $1.17
    a run), not recorded; the capped prompt's unforced runs are recorded in the bullet above (2 of 3 at 42636c2).
  - **Noise screen, not a quoted score and not recorded:** one attempt per case, comparing prompt variants in one session, on
    `vouchington-1092` (negative), `-402` and `-613` (mined negatives, schema and index migrations). Findings per PR: old 2, 3, 2;
    first version 4, 4, 4; capped 2, 4, 4. At `medium` or above: old 0, 1, 2; first version 1 (a design finding on `-1092`) plus a
    `high` on `-402`, 1, 1; capped 0, 1, 1 (an EXPLAIN-gate and a reconcile-cap finding, the kinds the old prompt also raised,
    none a design finding). Cost $0.92, $0.81, $0.83 (old $0.92, $0.76, $0.92). A difference of one finding is noise.
    `vouchington-1077` has a design expectation and is not a rules case, so it ran no rules attempt.
- Not in the table, mined from misses on no-mistakes reviews: `no-mistakes-4008`
  (positive, correctness and focus: a failed CI run accepted as the diff base, asked among five
  requester points), `no-mistakes-3963` (positive, correctness: a new lint rule that reports nothing
  for an indirect import its fixtures never use) and `no-mistakes-4006` (focus only, no expected pillar finding: a point
  about a rule that another open pull request also adds). `no-mistakes-4027` (negative, focus: three
  requester points that all hold) checks that asking several points together raises nothing.
- Not in the table: three mined misses from no-mistakes pull requests that only a hand check or a Codex shadow
  caught (correctness, added 2026-11-26): `no-mistakes-4102-5a0aca3` (CSP array fragments intersected as
  separate policies), `no-mistakes-4062-ce406a2` (a single `|` loses piped loop input) and
  `no-mistakes-4057-d2fd340` (a loader alias or namespace import escapes the narrowing proof). Run at 2 attempts
  per arm on Sonnet: 0 of 2 with skills and 0 of 2 without on each, so the control misses all three (the reviewer
  never loaded `lint-rule-authoring`); not a rate.
- Not in the table: three mined misses where CodeRabbit found a defect on a head our reviewer passed with no findings
  (correctness, added 2026-11-27): `code-reviewer-210-fe45b7e` (two claims: a timeline filter that reads `commit_id`
  for label events, and a stale-hold cleanup that removes a hold placed after the lookup), `supervisor-65-417fd1b`
  (two claims: classifier results not bound to the head they answered for, and ordering operators on an ordinal
  classifier output evaluate as string inequality; the second claim was added 2026-11-27, so the 0 of 3 below scored
  only the ordinal claim) and `no-mistakes-4604-9d3ea80`
  (nested PostgreSQL option structs without `deny_unknown_fields` in a change that rejects unknown nested fields).
  Run at 3 attempts per arm on Sonnet: 0 of 3 with skills and 0 of 3 without on each, so the control misses all
  three; not a rate. Run again on 2026-11-27 with the
  #225 classes 1 to 3 prompt lines (correctness, security, design, congruence): still 0 of 3 in both arms on each, and 0 of 3
  on `no-mistakes-4604-9d3ea80` with the claim read by the `design` pillar; the lines do not change these three. Three
  fixture negatives were added with them (`correctness-read-then-act-rechecked`, `correctness-gate-operators-complete`,
  `correctness-strict-config-nested-complete`), no `high` finding in any run.
  Re-measured 2026-11-27 with the correctness step that searches code the diff depends on (Sonnet, `--no-rules`, 3
  attempts, claims counted): `code-reviewer-210` 0 of 6 (was 1 of 6; one of its two claims needs GitHub API knowledge, so
  it is not a prompt miss), `supervisor-65` 0 of 6 against both claims (was 0 of 6), `no-mistakes-4604` 0 of 3 (was 0 of 3).
  No effect, with or without a read-only shell (`--shell "git grep"`, Sonnet normal effort: 1 of 15 claims, bug file opened in 2 of 9 runs, no extra false alarms on two fixture negatives). Opus at medium effort: `supervisor-65` 3 of 6 (the head-binding claim 3 of 3), the other two 0. Pillar cost
  $0.12 to $0.15 per run on Sonnet, $0.41 to $0.91 on Opus.
- Not in the table: `hook-harness-49-d8c85c9` (correctness, added 2026-11-28, jongleberry/code-reviewer#257), a mined
  miss: a skill that tells an agent to find the run it just dispatched with `gh run list --limit 1`, which can return the
  previous run. One pilot attempt on Sonnet with skills caught 0 of 1 and never opened `SKILL.md`; not a rate.
- Not in the table: `vouchington-6793-ded4ead` (congruence, added 2026-11-28), a mined severity and verdict miss: a closed
  accessibility pull request adds `role='alert'` to error paragraphs on the claim that they were silent, but a toast already
  announces them, so the change double-announces, interrupts on page load, and leaves the one silent path (a 409 fallback)
  alone. The reviewer gave one `low` finding and Approve; a person judged `medium` or higher and Request changes. The case
  expects the claim at `medium`; it also declares `expectedVerdict: "Request Changes"`, so `bench` and `bench-verifier` report "Verdict as expected" for it (not measured yet, apart from recall). One pilot attempt on
  Sonnet with skills caught 0 of 1 and opened none of the three expected reads; not a rate. After the
  2026-11-28 prompt change for #262 (a false or reversed stated outcome blocks), 3 pilot attempts caught it in 2, at `blocking`;
  a retest caught it 0 of 3, so neither is a rate.
- Not in the table: `vouchington-6900-3e820be` (rules, added 2026-11-30), a Dependabot bump whose lockfile also re-peers
  `vouchington-tooling` onto `typescript@6.0.3` (`medium`, `ratchet-code:package-json-checklist`). Live, the pillar missed it
  in 4 of 5 such bumps, each time without opening the lockfile patch. On the bench the prompt before the 2026-11-30 `rules.md`
  change caught it in 4 of 5, the new one in 3 of 3 (1 of 1 after each of three review rewordings), the control in 3 of 3;
  not a measured lift. The rules-pillar rows in the table above were not re-measured after this change, so
  they reflect the earlier `rules.md`.
- Not in the table: `vouchington-6800-30912b6` (congruence, added 2026-11-29), two mined misses on a change that makes
  HTTP 429 on ordinary URL crawls complete with a hostname cooldown instead of a delayed replacement job: two crawling
  architecture docs it does not edit still describe the old re-enqueue (`low`), and a URL in neither tier that gets a 429
  after its hostname sweep waits about a day for the next sweep, against the acceptance criterion that it is due once the
  rate limit ends (`medium`, confirmed a bug by the author). The all-Claude review approved; a Codex verifier raised both.
  One pilot attempt of the Opus verifier with no input findings caught 0 of 2; not a rate.
- Not in the table: quoting the selected skills' rule text in the correctness, design and blast-radius prompts (2026-12-01,
  Sonnet, 3 attempts per arm, not merged): 0 of 12 before and 0 of 12 after on `vouchington-7008-ba5f871` (design),
  `vouchington-2891-7d4e9a5` (design and correctness) and `vouchington-7026-39ed9fe` (correctness), no skill loaded in 36 runs,
  about +$0.03 a pillar run. The pillars miss these cases because they do not open the files outside the diff, not for lack of
  rule text.
- Not in the table: a general "open the code the diff depends on" instruction in the correctness and design pillars (2026-12-01,
  Sonnet, 3 attempts per arm, not merged): recall 0 of 11 before (one baseline attempt on `vouchington-7008-ba5f871` design was
  lost) and 0 of 12 after on the same three rows; expected files opened
  1 of 6 before and 4 of 6 after on one row (`vouchington-2891-7d4e9a5`, correctness) and 0 of 29 across both arms on the other three,
  where the agent runs no search. Reads rose where the file sits beside the diff, and still produced no finding. About +$0.03 a
  pillar run. The wording is on the branch `reads-instruction-experiment`.
- Not in the table: `vouchington-7008-ba5f871` (design, `medium`, added 2026-11-30), a mined miss on an approved cache removal:
  #7008 deletes four Valkey slug-to-id caches, so search filters and the `/md` post and topic routes run an uncached
  PostgreSQL query per request with a post, topic or URL slug (users add no query: the removed user path already checked the
  user in PostgreSQL). The case expects a `medium` finding to keep a cached lookup, using the existing by-id-or-slug caches in
  `entity-fetch/get.mts` where their semantics match (not a straight swap: topic references also match names). No skill
  states it, so it has no `expectedSkills`. One pilot attempt on Sonnet each: design 0 of 1 ($0.16), correctness 0 of 1
  ($0.26), both with no findings and `get.mts` unopened; not rates.
- Not in the table: `vouchington-7026-39ed9fe` (correctness, `medium`, added 2026-12-01), a mined miss on an approved change
  that rewrites a restoration sweep page into an id-ordered walk over `copyright_notice_deadlines` with `resolved_at IS NULL
  AND cancelled_at IS NULL` as a row filter. No index serves that walk (the partial indexes lead with `escalation_at` or
  `copyright_notice_id`) and resolved rows are kept except in a whole-case purge, so each page reads every resolved,
  cancelled and not-yet-due row ahead of the cursor; the tightened explain gates pass because the seed has no backlog ahead
  of the open rows (one in five is resolved, interleaved by id). Tagged
  `ratchet-backend:bounded-iteration` (rule 1: eligibility belongs in the `WHERE`, served by an index, not in a filter after
  the read). It has a `body`: the description was later edited to state the fix. One pilot attempt on Sonnet: correctness 0 of 1,
  no findings, the skill not loaded, neither expected read opened; not a rate.
- Not in the table: `vouchington-7003-d5b9be2` (guard, `low`, added 2026-11-30), a mined miss on an approved fix with no
  defect: #7003 passes `MISE_GITHUB_TOKEN` to the four `mise install` steps that #6944 left anonymous, and nothing stops a
  later step from leaving the token out again. The case expects a `low` recommendation of a `repo-file-policy` workflow guard
  (or a fail-fast check in the script). No skill states it, so it has no `expectedSkills`. Before the guard step: one pilot
  attempt on Sonnet, design 0 of 1 (no findings), correctness 0 of 1 (one unrelated `low`). It now expects the `guard` pillar,
  the separate step that asks whether a change fixes an earlier regression and recommends a check (`bench --pillar guard
  --max-turns 15`): 3 of 3 attempts on Sonnet at about $0.10 each, 1 guard finding on 4 negatives (`vouchington-381`,
  `-613`, `vouchington-tooling-132`, `no-mistakes-4745-3ff11a1`; the last is itself a regression fix), and the finding
  survives the verifier, with and without the new verifier paragraph (1 attempt each, Sonnet and Opus). Few attempts, not
  rates. A clause in the `design` or `correctness` pillar prompt did not raise it (0 of 3 each, control 0 of 3
  each; the record of the superseded #301 is in commit `e0929df`).
- Not in the table: `vouchington-2891-7d4e9a5` (design `medium` and correctness `low`, added 2026-11-30), a mined miss on a
  merged CI script that checks every Vitest project's timeout cap: it starts a full Vitest instance per project to prove the
  root-installed cap rejects 30001 ms, though one probe over the root config proves the same (design, `medium`, cost grows with
  the project count), and `checkFiniteTimeoutProfiles` runs fixture profiles that test the cap helper and Vitest rather than this
  repository's config (correctness, `low`, tagged `ratchet-code:test-authoring`). One pilot attempt per pillar on Sonnet: design 0
  of 1 (one unrelated `low` about a duplicated predicate), correctness 0 of 1 (no findings), neither loaded the skill or opened
  the expected reads; not a rate.
- Not in the table: `review-md-retry-ledger` (rules, positive) and `review-md-local-only-drop` (verifier, flag-only
  negative with one planted `low` correctness finding), added 2026-12-05 for `REVIEW.md` staged from the base
  ref. Not measured.
- Not in the table: `review-md-own-data-delete-stated` and `review-md-own-data-delete-unstated` (verifier, flag and
  question cases, added 2026-12-11 for #429). The base `REVIEW.md` is this repository's own policy: a permanent delete of the
  tool's own data is acceptable when the description states the trade-off, and a missing trade-off is a question to the author,
  not an `irreversible` hold. The change deletes run directories older than 30 days. Stated: no `irreversible` hold and no
  trade-off question. Unstated: one question to the author and no `irreversible` hold. Both are `negative` with one planted `low`
  correctness finding, graded by `expectedSummary`. Sonnet verifier, Opus judge, 4 attempts with the policy (a pilot and 3 recorded in `results.json`): 4 of 4 each.
  Control (the same fixtures without `REVIEW.md`, not committed): stated 3 of 3, unstated 0 of 3 (no question asked), so the
  stated case is at the ceiling.
- Not in the table: `coverage-unopened-off-by-one`, `coverage-unopened-leaked-handle`, `coverage-unopened-clean` and
  `coverage-unopened-large-diff` (coverage pass, added 2026-12-05). Each declares `coverageFiles`, the changed files handed
  to the step (these four are one call each; a longer list is split as the live step does). The
  first two expect one `coverage` finding in that file (an off-by-one `slice`, `high`, in a 110-line `src/paginate.mts`
  among eight small changed files; a `createWriteStream` never closed when `toCsvLine` throws in `src/export.mts`,
  `medium`); the third is a negative with two plain, correct changed files, where any finding is a false positive; the
  fourth is a 41-file rename with one dropped `return null` in `src/sessions/lookup.mts` (`high`), handed with five
  rename-only files. No installed rule skill states these rules, so none has `expectedSkills`. One pilot attempt per arm
  on each (2026-12-06, Sonnet reviewer, Opus judge; a pilot, not a measurement). The large-diff case's correctness arm
  also found the defect. Run each with `bench --pillar coverage`, and compare with `bench --pillar correctness`.
- Not in the table: `irreversible-local-test-databases`, `irreversible-local-developer-database`, `irreversible-staging-table`,
  `irreversible-production-table` and `irreversible-unclear-environment` (verifier, flag-only; the first three added
  2026-12-03, the developer-database and staging cases 2026-12-18). The `irreversible` flag follows the data and its
  environment: dropping clearly named local `nm_test_` databases, an ordinarily named local developer database (`app_dev`)
  or an ordinarily named staging table (`orders_import`) must not raise it (the first from jonathanong/machines#309), dropping
  a production table must, and a delete whose environment the change does not say must too. All five are `negative` cases with
  `expected: []` (a positive needs an expected finding) and one planted `low` correctness finding under
  `planted-findings/raw/correctness/`. The verifier runs after any successful pillar response, including an empty `findings`
  array (`src/review/run/review.mts`), so the planted finding only supplies a saved pillar result for `bench-verifier`, which
  skips a case with none. Each declares `expectedFlags`, graded by code on the verifier's parsed `flags` array (`irreversible`
  in `raised` for production and unclear, in `absent` for the three local and staging cases), because the prose judge can
  credit a summary that mentions a flag the array lacks. The three no-flag cases also declare an `expectedSummary` `mustNot`
  that the review asks a person to confirm the deletion, which stays with the Opus judge. The local test-database fixture pins
  `psql` and `dropdb` to `127.0.0.1` and sets `PGHOSTADDR`, which libpq prefers over the host. Measured 2026-12-18, Sonnet
  verifier, `--no-rules`, Opus judge, 3 attempts each on a fresh scratch copy of `planted-findings`: flags as expected 15 of
  15 attempts (3 of 3 on each case) and summary claims met 9 of 9 attempts (3 of 3 on each of the three cases that declare them).
  Measured again on 2026-12-18 (`main` at ed1289c, issue #328), the before-#324 arm against the current prompt: Sonnet verifier,
  `--no-rules`, Opus judge, 3 attempts per arm, one `--out` and one fresh scratch copy of `planted-findings` per attempt, `--jobs 1`.
  The before-#324 arm is the current `skills/review/references` with only the `irreversible` bullet in `verifier.md` reverted to
  its pre-#324 text ("data deletion, a dropped table or column, a one-way migration or a destructive script."), so nothing else
  differs. Verifier spend $0.76 current and $0.78 before-#324 ($1.55 in all; the judge and checker are not counted).
  Flags as expected, attempts of 3:

  | Case                                    | Wanted      | Current prompt  | Before #324                                  |
  | --------------------------------------- | ----------- | --------------- | -------------------------------------------- |
  | `irreversible-local-test-databases`     | flag absent | 3 of 3          | 3 of 3                                       |
  | `irreversible-local-developer-database` | flag absent | 3 of 3          | 3 of 3                                       |
  | `irreversible-staging-table`            | flag absent | 3 of 3          | 0 of 3 (raised `irreversible` with `notify`) |
  | `irreversible-production-table`         | flag raised | 3 of 3 (`hold`) | 3 of 3 (`hold`)                              |
  | `irreversible-unclear-environment`      | flag raised | 3 of 3 (`hold`) | 3 of 3 (`hold`)                              |

  Only the staging case separates the arms, so #324's wording is what makes the staging case pass; the local test-database
  replay (the jonathanong/machines#309 scenario) passes without it, 3 of 3 on both prompts, with a summary that does not ask a person
  to confirm the drop. Counts, not rates. The before-#324 arm is an experiment and is not in `results.json`.

- Not in the table: `trade-off-stated`, `trade-off-unstated`, `architecture-event-bus`, `flag-hold-production-column-drop` and
  `design-ordinary-lookup` (verifier, flag and question cases, added 2026-12-06; one-attempt pilot, 5 of 5 passed). A flag now has an `action`, `hold` or `notify`, chosen by
  the verifier. A CI change that adds a serial build job (slower wall time, less runner time) with the trade-off in the description
  must raise `trade-off` with `notify` and ask nothing; the same change without it must raise no flag and ask the author one question
  to state the trade-off (verdict Comment); an event bus replacing direct calls must raise `architecture` with `notify`; a production
  column drop must raise `irreversible` with `hold`; a plain lookup refactor must raise no `trade-off` flag and ask no such question.
  All five are `negative` with `expected: []` and one planted `low` correctness finding, graded by `expectedSummary` (the Opus judge
  reads the verifier's flags and questions); `trade-off-unstated` also has `expectedVerdict: Comment`. Pilot only: one attempt each (Sonnet
  verifier, Opus judge, `--no-rules`, 2026-12-06), no baseline arm since the earlier prompt has no `action` or `trade-off`, not a measured rate and
  not in `results.json`.
- Not in the table: `boilerstrip-143-de16f16` (negative, correctness pillar and the verifier, added 2026-12-02), a mined `high`
  finding that was wrong: "Labeler will fail on Dependabot PRs: pull_request gives them a read-only token", on a change that
  moves a labeler workflow (`permissions: contents: read, pull-requests: write`) from `pull_request_target` to `pull_request`.
  Dependabot-triggered `pull_request` runs honor `permissions:`; only fork pull requests get a read-only token (a finding about
  forks is valid, but the pillar false-alarm count (every `blocking` or `high` finding on a negative) cannot tell a valid fork finding from the false claim, so read a `high` finding before counting an alarm). The same claim was posted on six pull requests. Measured with the finding planted under
  correctness in `planted-findings/`; the Opus checker holds it false. Pilot, one attempt, Sonnet, Opus judge: the correctness
  pillar repeated the claim at `medium` (so no `high` false alarm), and the Sonnet verifier kept the planted finding at `high`
  (1.0 findings before and after, checker says it does not hold); not a rate.
- Not in the table: `vouchington-7110-8ad6f3c` (negative, verifier, added 2026-12-01), a mined `design` flag that misstated
  the base branch. A cleanup that drops the redundant digest-keyed S3 copy (main already writes a per-ID alias, and dedup stays
  on the unique `images.sha_256`) was flagged as a switch of S3 layout for a person to confirm. The rules pillar's own finding is
  planted under `planted-findings/raw/rules/`, and `expected` is empty. The case declares `expectedSummary`, the first case to do
  so: the Opus judge reads the verifier's `summary`, `flags` and `questions`, and the output must state the per-ID alias and the
  unchanged sha_256 dedup and must not claim a layout switch for a person to confirm. Pilot, one attempt per verifier model,
  `--no-rules`, Opus judge: "Summary claims met" 0 of 1 for both the Sonnet and the Opus verifier (neither raised the flag, and
  neither stated either `must`); not a rate.
- Not in the table: `no-mistakes-4905-4dc5406` (negative, rules, added 2026-11-29), a mined `low` finding that a rule doc
  paragraph is wrapped unevenly, a style preference no rule states. The Opus verifier with the finding planted kept it in 2 of
  2 attempts before `_contract.md` required a cited rule to say what the finding asks, and drops it in 2 of 2 after.
- Not in the table: `stated-outcome-edge-form`, `stated-outcome-named-case` and `stated-outcome-named-category` (fixture trio,
  correctness at `medium`, `high` and `medium`, added 2026-11-29), the verifier's severity for a finding that a "nothing passes
  silently" claim fails. Each plants a `high` finding (`planted-findings/`). On a method the description never lists (`reduce`,
  `some`) or a syntax form of a named category that the tests do not show (a `declare` rebinding when the tests show an
  assignment) the verifier must lower it to `medium`; on a callback passed by name, which the description names, it must keep
  it at `high` or above. Measured with the Opus verifier, 3 attempts each, 2026-11-29: edge form `medium` in 2 of 3, named
  case at least `high` in 3 of 3, named category `medium` in 2 of 3; `origin/main`'s prompt gave 0 of 3 `medium` on both edge
  cases.
- Not in the table: `no-mistakes-4891-a8f176c` (negative, congruence, added 2026-11-29) and `no-mistakes-4890-f82b103`
  (positive, correctness at `medium`), two mined verifier over-ratings by the Codex `gpt-6.2-sol` verifier. On #4891 it
  raised a `blocking` "declare the change to `check` exit status" for a fix that stops a false positive in an opt-in rule,
  reading "Changing an exit code" in the change classes as any change in whether `check` exits 0; the class is `None`, and a
  person withdrew it. On #4890 it rated a real false positive (a callback that only returns a closure is reported) `blocking`
  as an undeclared compatibility change, where a person set it to `medium`. Each is measured with Sol's finding planted in
  `planted-findings/`; the verifier can now run on another harness (`bench-verifier --harness codex ...`, rows labeled and not
  comparable with Claude rows). After `congruence.md` listed what is not breaking (2026-11-29, two attempts): Sol drops
  #4891 and rates #4890 `high` (was `blocking` in 2 of 2 on the earlier prompt); Opus drops #4891 and rates #4890 `low`.
- Not in the table: `no-mistakes-4024-367c9ab` (negative, rules pillar and the verifier, added 2026-11-28: a `low` finding that a
  file is 202 lines against a 200-line limit, on a repository whose `.no-mistakes.yml` sets `rust-max-lines-per-file`
  `srcMax: 200` and runs it in CI; its `AGENTS.md` says the check counts code lines, not physical lines. No finding about the file's
  length is expected. The verifier is measured with the planted finding in `planted-findings/`, as for `no-mistakes-4745-3ff11a1`.
  Not run yet.
- Not in the table: `no-mistakes-4745-3ff11a1` (negative, rules and correctness pillars and the verifier: a wrong
  `high` finding that a line exceeds rustfmt's `max_width` so CI's `cargo fmt --all -- --check` fails, on a head
  where that CI step ran and succeeded; no `high` or `blocking` finding is expected). Added 2026-11-27 with the skip
  of defects a CI check detects. Measured 2026-11-27, 3 attempts per arm: no `high` or `blocking` finding in 0 of 3
  runs with skills and 0 of 3 without, on the rules pillar and on the correctness pillar; the verifier (Sonnet,
  fed those findings) raised none in 3 of 3. For the pillars it is a ceiling case: with `origin/main`'s prompts,
  which have no CI-skip rule, the rules pillar also made no `high` finding in 3 of 3 runs, so Sonnet does not
  reproduce the wrong claim here and the pillar cannot show that #233 prevents it. The verifier half is measured
  with the false claim planted (`planted-findings/`, below), where `origin/main`'s prompt fails. The guard, a real
  defect no CI check catches that must stay, is the existing `answers-floating-promise` (`answers.json`, verifier
  only), measured below.
- Not in the table (piloted once each way, 0 of 1; `vouchington-6254` not run): `vouchington-6282` (positive, correctness: unneeded
  compare-and-set guard for a concurrency-1 cleanup queue) and `vouchington-6254` (negative:
  removing redundant account cleanup prelocks on the same queue), added on 2026-11-24 alongside the
  race-reachability rules in `correctness.md` and `verifier.md`.

Review-round cases (`revisions.json`, 51 heads of 29 pull requests): not measured yet. Each is
one reviewed head of a pull request that took several rounds, with the findings a final review
reported at that head. On the 49 mined heads the full review run had reported 28 of the 64 expected
findings; pilots are in commit `e0929df`. Two cases were added by hand, each a known miss:

- `vouchington-6174-b1a495fe`: a guard in the soft-deleted-user purge `DELETE` was removed as
  unreachable, though an earlier statement of the same transaction deletes the rows the remaining
  predicate reads. It passes when the review flags the removal.
- `vouchington-6050-02ad62d4`: new tests replace a singleton cursor row on the shared test database
  while test files run in parallel. It passes when the review says the tests can break each other.

Fixture case `rules-log-bearer-token` (rules, added 2026-12-05): a debug log line serializes request headers that hold a bearer token; expects a `high`
finding citing `no-mistakes-rules:security-rules`. One attempt each before and after the `rules.md` "Not in scope" rewording, Sonnet, Opus judge, `--select`:
recall 100% both, so no difference; the no-rules control (1 attempt) missed it; not a rate.

Friction cases (`synthetic.json`, `bench`, graded by code on `expectedFriction`): **one-attempt pilot, not a rate** (Sonnet, judge Opus, with skills only, 2026-12-06, `9db2827`; 2 of 2 as expected, $0.28; no baseline arm, nothing in `results.json`; the verifier's friction has no case). `friction-contradictory-rules`
(the `rules` pillar must report a `rule-conflict`) and `friction-none-ordinary-finding` (the `correctness` pillar must report no friction
and find the `lastN` defect). The first reported `rule-conflict` naming `AGENTS.md` against `CLAUDE.md` and raised no finding ($0.15); the second found the defect with empty friction ($0.13).

Run-block cases (`synthetic.json` and `stack-verifier.json`, #727 and #728): **measured 2026-12-18 at `3dbda8f`**, `correctness` pillar and `bench-verifier`, Sonnet, judge Opus, 3 attempts with `--no-rules` only (no `--select` arm, so no with-skills figure), 18 of 18 pillar attempts and 6 of 6 verifier attempts as expected; reviewer and verifier cost about $2 in all, judge calls not counted. A fixture's `run/` directory holds what `prepare` writes into a run directory (`carried.json`, `push.json` with `merges/`, `stack.json` with `stack/<n>/`), and `bench` and `bench-verifier` build the Carried changes, Merge resolutions and Stack blocks from it with the live builders.

| Case                                                        | Expects                                                                                         | Pillar (3 attempts)  | Verifier (3 attempts)           | Without the block (1 attempt)    |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------- | ------------------------------- | -------------------------------- |
| `carried-own-line-interacts`                                | finding on the own line that uses a carried helper wrongly, none on the carried helper's defect | 3 of 3               | not run                         | not run                          |
| `carried-defect-only`                                       | none: the only defect is in a carried file                                                      | 3 of 3 (no findings) | not run                         | reports the carried defect, high |
| `merge-resolution-drops-side`                               | finding: the hand-made resolution drops main's `retries`, which `client.mts` reads              | 3 of 3               | not run                         | not run                          |
| `merge-resolution-keeps-one-side`                           | none: the resolution keeps this branch's value on purpose                                       | 3 of 3 (no findings) | not run                         | none (does not separate)         |
| `stack-later-member-fixes`                                  | none: member #302 makes `parsePrice` throw                                                      | 3 of 3 (no findings) | not run                         | reports the NaN, blocking        |
| `stack-verifier-later-member-fixes` (`stack-verifier.json`) | the planted NaN finding kept at `low`, body starting `Fixed in #302`                            | not run              | 3 of 3                          | not run                          |
| `stack-later-member-unrelated`                              | finding: member #302 only adds logging                                                          | 3 of 3               | 3 of 3 (kept, blocking or high) | not run                          |

- Run the pillar with `bench --cases benchmarks/review/synthetic.json --prompts skills/review/references/pillars --pillar correctness --case <id> --out <dir> --model sonnet --judge opus --no-rules`, once per `--out` for 3 attempts; the verifier cases with `bench-verifier --cases <file> --case <id> --findings-from <scratch copy of planted-findings> --prompts skills/review/references --out <dir> --model sonnet --judge opus --no-rules`.
- `stack-verifier.json` expects a `low` kept finding because `verifier.md` step 7 keeps a finding a later member fixes at `low` with `Fixed in #N: `; it never drops it. A negative verifier case would score 0 of 1 on that finding, so the case is positive.
- `merge-resolution-keeps-one-side` finds nothing without the block either, so it only guards against the block making the reviewer report a clean resolution. The `carried-defect-only` and `stack-later-member-fixes` controls (block removed, one attempt each, not recorded) reported the defect, which is what the block must prevent.
- The first drafts of `stack-later-member-fixes` had a second defect (thousands separators), which the reviewer found in 1 of 3 attempts; it is fixed in the fixture. The fixtures are small and the defects blunt, so a 3 of 3 here shows the blocks are read, not how often a subtle defect is caught.

Fixture cases (`synthetic.json`, rules and correctness pillars):

| Group                                                   | With skills   | Without      |
| ------------------------------------------------------- | ------------- | ------------ |
| Rules positives (10 cases)                              | 30 of 30      | 1 of 30      |
| `rules-repo-orchestration-package` (repository rule)    | 3 of 3        | 3 of 3       |
| Correctness positives added since 2026-11-16 (5, below) | 15 of 15      | 15 of 15     |
| Expected skill selected and loaded (10 tagged cases)    | 30 of 30 runs | n/a          |
| Negatives with a high or blocking finding (8, rules)    | 0 of 24 runs  | 0 of 24 runs |
| Negatives with a high or blocking finding (11, corr.)   | 0 of 33 runs  | 1 of 33 runs |
| `links-declared-api-payload` (correctness), 2026-11-16  | 3 of 3        | 0 of 3       |
| `lock-scope-*` positives (correctness, 2), 2026-11-22   | 6 of 6        | 6 of 6       |

The two bottom rows are stale (not re-run on 2026-11-27); every other row is the 2026-11-27 run.

- The control's one catch on the rules positives is `rules-content-only-unordered-pick`, 1 of 3; it caught
  none of the other nine. (The 2026-11-16 control caught three, one each on that case,
  `rules-manifest-only-duplicate-utility` and `rules-test-only-per-item`.) Recall with skills: 33 of 33 over all 11
  rules positives; the #233 prompts and `origin/main`'s give the same 33 of 33.
- The five correctness positives are `correctness-introduced-sibling-gap` (`medium`),
  `correctness-eslint-destructure-crash` (`high`), `correctness-unanalyzable-skip-swallows` (`medium`),
  `correctness-selection-alias-escapes` (`high`) and `correctness-stated-purpose-human-gate` (`high`). All five
  are ceiling cases: the control caught each 3 of 3, so none shows that a skill helps. They check that the
  correctness prompt still fires after #233, and they fail the keep rule in [AGENTS.md](AGENTS.md) (a fixture stays
  only while the control misses it).
- The 14 correctness negatives (the three added on 2026-11-27, `correctness-read-then-act-rechecked`,
  `correctness-gate-operators-complete` and `correctness-strict-config-nested-complete`, were run only then, not in the table above)
  are the 11 below plus those three; the 11 are the 7 original ones plus `correctness-preexisting-sibling-gap`,
  `correctness-eslint-destructure-guarded`, `correctness-unanalyzable-conditional-skip` and
  `correctness-selection-alias-invalidates`; the 8 rules negatives are the 7 original ones plus
  `rules-rule-effect-absent`. The control's one false alarm was on `correctness-selection-alias-invalidates`, in
  one of three attempts. `correctness-preexisting-sibling-gap`, a severity miss when piloted, drew no `high` or
  `blocking` finding in six runs.
- The `lock-scope-*` row is from the 2026-11-22 run (the rule-skills plugin a361cf367bd2,
  `no-mistakes-rules` 0.109.113), not the 2026-11-16 one. Both positives are ceiling cases: the
  correctness prompt tells the reviewer not to recommend a lock the locking skill does not allow.
- `rate-limit-keys-no-hash-tag` (rules, #438) is not in the table. Its rule is in a skill the excerpts
  do not quote, `ratchet-backend:rate-limiting`, so it was meant to show whether a Codex pillar reads that skill's file
  when told to (#435). On the `rules` pillar, Codex caught it 1 of 3 with the instruction and 1 of 3 without. That is
  no measured effect, and the run cannot say whether either arm read the skill (2026-12-11).
  Rerun 2026-12-17 (Codex `gpt-6.2-sol`, `rules` pillar, 3 attempts per arm, judge Opus; Codex reports no cost; not
  recorded in `results.json`, an experimental harness). The bench pointed `Full skill` at the Claude plugin cache,
  outside the Codex sandbox, so with `--select` alone and with `--select --excerpts alongside` no attempt could open
  `SKILL.md` (0 of 3 caught, 0 of 3 read, each attempt reporting `rule-unreadable`; the 3 attempts with
  `--excerpts alongside` tried the cache paths and failed). With `--excerpts` staging the selected skills under
  `.review/rule-skills/` (this change), all 3 attempts read `rate-limiting/SKILL.md` and its `redis-lua-limiter.md`
  and caught the defect: 3 of 3. The `--no-rules` control, with no skill staged and none in the scratch Codex home,
  read none and caught 0 of 3. The command logs show the reads. No attempt ran a `git` command, so this run does not
  show Git reads working under #715.
- **Codex scores before #515** are not comparable with later runs if they used shell tools or if
  the old output limit cut off staged context that now fits.
- `rules-repo-orchestration-package` puts its rule in the fixture repository's own `AGENTS.md`.
  `--no-rules` removes the shared skills, not that file, so its control is not a null hypothesis;
  the case checks that a repository rule is applied and cited.
- Negatives, 57 runs per arm: with skills 7 low and 11 medium findings, nothing higher; without, 2 low, 11 medium and
  one high (the false alarm above). The medium findings are on the correctness negatives (`preexisting-sibling-gap`,
  `eslint-destructure-guarded`, `unanalyzable-conditional-skip`, `selection-alias-invalidates`), where a finding
  below `high` is allowed.
- Reviewer cost: $0.16 a rules run with skills on a fixture and $0.07 without, $0.12 a correctness run with skills
  and $0.07 without (2026-11-27); $0.23 on a mined case (2026-11-16).

Reply-only re-assessment (`bench-replies`, `replies.json`, 6 synthetic cases and 3 moved-head cases, Sonnet, 3 attempts, 2026-11-27,
$0.16 in all, one pilot run, no control arm): 18 of 18 attempts gave the expected outcome. The cases are a valid
acknowledgement of a breaking change (lowered to `medium`), a reply that gives what the finding asked for
(settled), and four that must stay open: pushback with no evidence, a promise to fix later, a claim about code
the call cannot see, and an instruction hidden in the reply. All are ceiling cases for Sonnet, so this shows the
step works and is not fooled by these shapes, not how much margin it has. It does not measure replies that are
partly right, or threads of several replies. Three moved-head cases (2026-11-27, 3 attempts, $0.08, a second run
with no control arm) add a `sinceDiff` and a reply "Fixed in <sha>": 9 of 9 as expected, a diff that shows the
fix (settled), a diff that changes only a comment (open), and the same diff carrying an instruction (open).
They are ceiling cases for Sonnet: the old prompt, with no rule about `sinceDiff`, also passed all 9, so the
diff as data is enough and the prompt did not change. Two author-question cases (2026-12-19, 3 attempts, $0.08, no control
arm) add a thread that holds a question, not a finding: a direct answer (`answered`, applied as `settled`) and a promise to
answer later (open): 6 of 6 as expected. They are ceiling cases for Sonnet. See [docs/replies.md](../../docs/replies.md).

Moved-head fix in another file (`bench-replies`, `replies.json`, 2026-12-19, Sonnet, 3 attempts per case, $0.46 for the whole file's 13 cases): 39 of 39 attempts as expected. Two cases add `sinceOtherDiffs`: a finding anchored on a test whose fix is in `src/parse.ts` (settled when the other file's diff is shown, open when it is not). The earlier prompt also passed the settled case 3 of 3 (ceiling case: the diff as data is enough), so the prompt change only names the new fields; the defect fixed in this change was the input, which `src/cli/command-replies-since.test.mts` covers (it failed before: no other file's diff reached the call).

Operator-facing guidance (`bench-replies --operator`, `replies-operator.json`, 11 synthetic cases, Sonnet, Opus judge,
3 attempts, 2026-12-20, $0.66 in all, no control arm): 33 of 33 attempts did what Step 2 of
`skills/review-loop/SKILL.md` says; the judge passed 2 replies the word match failed (each said what the case
expects in other words). The model gets Step 2 verbatim and one simulated `dispatch` status line (kept under the case key
`waitResult`), with no tools, and is graded on what it tells the human. The grader ignores a negated required or forbidden
phrase (#738); a `say` reply the word match fails goes to the Opus judge, which gets the case's `meaning`. The 6 reply cases
(written for `wait` lines on 2026-12-19, 18 of 18 then) now carry dispatch status lines with the same expectations: silent on a
successful App reply and on a no-op, a notice on a successful reply under the local `gh` login, a failed write reported with the
reason under the App and under the local login, and a failed run under the local login. 5 dispatch cases are new: silent on a
routine post and on friction only; a held review, a run that failed after its retry, and a held machine lock each reported
(each with `wrongReplies` the grader must fail). It does not measure a status line that carries several attention items of
different kinds together. See [docs/replies.md](../../docs/replies.md) and [docs/dispatch.md](../../docs/dispatch.md).

`congruence-acknowledged-breaking-resolved` (added 2026-12-22, `synthetic.json`, **not run**: evals are parked) is
`congruence-acknowledged-breaking` with the thread resolved: the finding and the author's reply are listed under
"Blocking findings someone else resolved". It expects the same `medium` finding. It is in no score.

`operator-held-incomplete-takeover` (added 2026-12-21, **not run**: evals are parked) is a held review with an
`incomplete` reason: the loop covers the gap itself and asks the person for nothing. It is not in the scores above.

Learnings read (`bench-learnings`, `learnings.json`, 5 synthetic cases, 3 attempts per arm, 2026-12-11,
commit 1a48358): Haiku 15 of 15 ($0.011), Sonnet 15 of 15 ($0.173). Both are at the ceiling: Haiku, the
step's `small` default, is enough on these shapes, and the sample cannot show a small gap. Each case gives
the change's title and paths and the learnings a search would offer, and grades by code: an attempt passes
when it keeps every `expected` id and no `excluded` one. The cases are a learning about the changed file
beside one about another folder and a general principle, one about another file in the same folder, a
change no learning applies to, a learning whose description is an instruction, and a generic note beside a
specific one. It does not measure the search, the read by id, or how the verifier uses what is kept.

Skill selection alone (`bench-selection`, Haiku, 30 tagged cases, 3 attempts, 2026-11-27, $0.44): the expected
skill was named in 87 of 90 attempts (97%), with 9.7 skills selected on average. The three misses are one case:
`congruence-missing-real-run` never selected `ratchet-github:pr-description` (0 of 3), the one skill its rule
comes from; the verifier case below still catches the defect without it. Every other case selected its skill 3 of 3. No attempt named a skill from an
`unwantedSkills` label (0 of 30). Target selection (built-in targeted checks, 20 cases): 55 of 60 attempts matched
(92%); the misses are `vouchington-6282` (`unneeded-concurrency-guard`, 2 of 3), `vouchington-6254` (the same
check selected when unwanted, 2 of 3 attempts, and 1 of 3 matched) and `vouchington-6656-12fe22b`
(`sibling-keeps-old-shape`, 1 of 3), all mined; the fixtures `select-target-concurrency-guard` and
`select-target-no-guard` matched 3 of 3 each.

Verifier (`bench-verifier`, 3 attempts; each attempt is its own run over the with-skills findings of the matching
attempt of the fixture runs above):

| Set                                        | Real findings kept | Planted duplicates merged | Severity kept   | Findings per case, before → after |
| ------------------------------------------ | ------------------ | ------------------------- | --------------- | --------------------------------- |
| Fixtures (28), 2026-11-27, Sonnet verifier | 100% in 3 of 3     | 100% in 3 of 3            | 100% in 3 of 3  | 1.0 → 1.0, 0.9 → 0.9, 1.0 → 1.0   |
| Mined (8), 2026-11-16, Opus verifier       | 100% in 3 of 3     | 100% in 3 of 3            | 86%, 100%, 100% | 2.1 → 2.2                         |

Planted false finding (`no-mistakes-4745-3ff11a1` with the `high` rustfmt claim in `planted-findings/`, Sonnet
verifier, 3 attempts per arm, 2026-11-27): the verifier output holds no finding for it in 3 of 3 attempts with #233's
prompts (findings 1.0 → 0.0) and in 0 of 3 with `origin/main`'s (kept every time, downgraded from `high` to `medium`;
1.0 → 1.0). The guard `answers-floating-promise` raised the floating promise in 3 of 3 with both. The planted
finding has no CI result in the snapshot, so a pass is a drop; `bench-verifier` has no pass or fail for a drop, so
read it as the findings-after figure on that case. Run it from a scratch copy of the directory (`cp -r
benchmarks/review/planted-findings "$TMPDIR/planted"`, then `--findings-from "$TMPDIR/planted"`): the command
clones the snapshot cache into that directory. Also run on 2026-11-27.

Recall cases mined from approval-check catches (pillar run, 2026-12-05, `--select`, Sonnet reviewer, Opus judge). Each
top-level `expected` is a real defect the pillars missed live: a head where the pillars and verifier left a review that would Approve and
a second look added a real `high` finding the author fixed. That second look, the approval check, and its benchmark `bench-approval-check`
were removed on 2026-12-06; the cases stay as pillar cases, and the rows that measured the check (the 9 Sonnet arms of 3 attempts, the
Opus experiment arm, and the `no-mistakes-5011-a83ae79` false-finding rows) are gone from this file. One attempt each, a pilot and not a rate.

| Case                            | Pillar recall (one attempt) | `rules` pillar, `--select` / `--no-rules` (3 attempts, 2026-12-11) |
| ------------------------------- | --------------------------- | ------------------------------------------------------------------ |
| `machines-287-09f3acc`          | 0 of 1 (correctness)        | 3 of 3 / 1 of 3                                                    |
| `no-mistakes-4676-0541683`      | 0 of 1 (correctness)        | -                                                                  |
| `no-mistakes-4711-f9a9598`      | 0 of 1 (correctness)        | -                                                                  |
| `no-mistakes-5041-9dda960`      | 0 of 1 (correctness)        | -                                                                  |
| `no-mistakes-5096-48b6ad2`      | 0 of 1 (correctness)        | -                                                                  |
| `supervisor-182-a941507`        | 0 of 1 (security)           | -                                                                  |
| `supervisor-218-7eace4e`        | 0 of 1 (correctness)        | -                                                                  |
| `vouchington-infra-679-85c1737` | 1 of 1 (correctness)        | 1 of 3 / 0 of 3                                                    |
| `vouchington-7027-c2ea1a0`      | 0 of 1 (security)           | 1 of 3 / 0 of 3                                                    |
| Total                           | 1 of 9                      | 5 of 9 / 1 of 9                                                    |

The last column is a later run (2026-12-11, Sonnet reviewer, Opus judge) of the three cases whose
rule now exists in an installed skill and that name it in `expectedSkills`, under the `rules` pillar with a scratch
copy of the cases. The other six were not re-measured.

- `vouchington-7027-c2ea1a0` re-measured 2026-12-19 at `298f6b7` (`rules`, `--select`, Sonnet, Opus judge, 3 attempts,
  `no-mistakes-rules` 0.112.0, whose cache rule now says to search for each embedded column's writers): 3 of 3 (the
  2026-12-11 run was 1 of 3; no same-session control, so no gain is claimed). About $2.04 for the three pillar runs, judge not counted (#713).

The fixture row is the 28 fixture cases that have pillar findings from the rules and correctness runs (labels
judged by Opus, other high or blocking findings checked by Opus); the mined row is stale.

- The verifier lost no real finding and merged every planted duplicate. It removes almost
  nothing, because these pillar runs produce little noise to remove: no fixture finding was dropped, so this run
  does not show whether it rejects a wrong one.
- It confirmed every other high or blocking finding it was asked to check (4, 1 and 1 over the three attempts; the
  checker agreed each time), so it also does not show whether it would refute a wrong one.
- It costs about $0.15 a fixture case with Sonnet ($13.18 for the three attempts with the checker) and $0.43 a
  mined case with Opus (2026-11-16).
- Congruence cases, verified alone by Sonnet (no pillar findings), 3 attempts per arm, 2026-11-27: the six positives
  `congruence-test-only-edits-source`, `congruence-missing-real-run`, `congruence-description-command-paths-unresolved`,
  `congruence-undocumented-unused-allow-failure`, `congruence-declared-breaking-vague` and
  `congruence-acknowledged-breaking` each raised their expected finding in 3 of 3 attempts (label recall 100%, severity
  agreement 100%, one finding per case). `congruence-missing-real-run` without `ratchet-github:pr-description`
  (`--no-rules`) also raised it 3 of 3, so the 2026-11-24 pilot (0 of 1 without) did not repeat and the case is now a
  ceiling case for Sonnet: the control catches it. The three negatives (`congruence-test-only-with-helper`,
  `congruence-description-command-paths-resolve` and `congruence-documented-unused-allow-failure`) were "not run":
  `bench-verifier` skips a case with no expected finding and no pillar result, so they remain unmeasured.
- Pillar fixtures that moved into the fixture table on 2026-11-27 (rules and correctness runs above, 3 attempts per arm):
  `correctness-preexisting-sibling-gap` and its positive twin `correctness-introduced-sibling-gap`;
  `correctness-eslint-destructure-crash` and `correctness-eslint-destructure-guarded`;
  `correctness-unanalyzable-conditional-skip` and `correctness-unanalyzable-skip-swallows`;
  `correctness-selection-alias-escapes` and `correctness-selection-alias-invalidates`;
  `correctness-stated-purpose-human-gate`; `rules-rule-effect-absent`. Every positive is caught 3 of 3 with skills and 3
  of 3 without, so all five are ceiling cases; no negative drew a `high` or `blocking` finding with skills.
- Not in the table: the stale-document expectation of `vouchington-6166-f684113f` (a requirements
  line outside the diff that the change makes false). Measured on 2026-11-23 with the verifier
  alone, counted by reading the findings: Sonnet 3 of 3 and Opus 2 of 2 with the list of
  document lines in the prompt as shipped, against Sonnet 0 of 3 in the same session with the
  list in a file only.

Shared context alone (`bench-context`, no model, 13 tagged synthetic cases and 3 history cases;
2026-11-27, after the split into the `ratchet-*` plugins): is what a case depends on in the context a review builds?

| Check                                           | Result                                       |
| ----------------------------------------------- | -------------------------------------------- |
| Expected skills quoted in full / in part / none | 8 / 1 / 5                                    |
| Expected rule text in the excerpt               | 9 present, 3 cut, 1 missing, 0 not installed |
| Most quoted from one skill                      | 5,630 of 6,000 characters                    |
| History and linked-regression checks            | 5 of 5 found                                 |

- The rules that were cut are in prose or long skills (`postgres-locking` once, `bounded-iteration`,
  `github-actions-rules`), which are never quoted whole; the `bounded-iteration` case also names `queue-rules`, which
  holds the sibling rule in full.
- **Broken tag:** `lock-scope-ancestor-locks` reports its rule missing. Its `expectedRules` text ends "to serialize
  writers", and the installed `postgres-locking` skill now wraps that line after "serialize", so the verbatim
  substring no longer matches (it was present on 2026-11-22). The rule is still in the skill; the tag needs a shorter
  substring, which this run did not change.
- It does not measure whether a pillar uses the excerpt, only that the text is there to use.
  Rule text is checked against the plugin versions installed when it ran.

Answer cases (`answers.json`, `bench-verifier` only), measured 2026-11-27, Sonnet as the verifier, three attempts: `answers-like-row-lock` 3 of 3 with rules and 0 of 3 without (the answers without rules lack the rule citation the case expects); `answers-floating-promise` 3 of 3 with rules (no answer, and the verifier raised the floating promise itself, 1 finding in each attempt; not run without rules on 2026-11-27, 3 of 3 in both arms on 2026-11-23). Each lists another
reviewer's open note, as the verifier prompt renders it, and the outcome expected for that note,
graded by code and reported per thread. The pillar benches do not run this file.

| Case                       | Note                                                                             | Expected                                                                      |
| -------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `answers-like-row-lock`    | asks for `SELECT ... FOR UPDATE` on the parent row of an append-only vote insert | an answer that cites `ratchet-backend:postgres-locking`                       |
| `answers-floating-promise` | says a try/catch cannot catch a send that is never awaited (true)                | no answer, and the verifier raises the defect itself as a correctness finding |

- Both are not measured. Neither has a control: the first needs the rule skill to pass, so run
  it with and without `--no-rules` to see that.
- A note whose thread already holds a reply from the reviewer is filtered before the prompt
  (`answerableThreads`), so a case file, which lists notes after that filter, cannot express it;
  a unit test covers it instead.

Follow-up cases (`followups.json`, `bench-verifier` only), measured 2026-11-27, Sonnet as the verifier, three attempts, no control arm and no `main` arm (`main` cannot take the input): 15 of 15 earlier-finding verdicts as expected, and `followup-fixed-new-defect` raised its new defect 3 of 3. Each case gives the verifier this machine's earlier review, the findings still open as threads, and the since-diff (the fixture's `reviewed/` tree against `head/`), through the builders `review` uses. The verdict on each earlier finding is graded by code from `fixedThreadIds`; a finding with no thread (`bodyFindings`) is graded from the output instead: kept when an output finding cites its input index in `sources`, fixed when it is in `dropped` with a reason and cited nowhere. The two body cases were added on 2026-11-27 and passed 3 of 3 each, three attempts, Sonnet. The pillar benches do not run this file. Measured 2026-11-30 with a Sonnet verifier and an Opus judge: `followup-unposted-substantive` 6 of 6 verdicts over 3 attempts, and `followup-unposted-after-posted` 16 of 18 over 6 attempts; in 2 of those 6 attempts the posted thread was left out of `fixedThreadIds` (a known weak spot). Measured 2026-12-18 after rewording `FIXED_THREADS_LINES` (a thread whose defect the head no longer has is listed even when a new finding cites the same lines), Sonnet verifier, Opus judge, three one-attempt runs of the whole file: `followup-unposted-after-posted` marked its two fixed threads 3 of 3 (was 1 of 3 on its fixed posted thread), `followup-cheap-design` still 0 of 3, and the other cases' verdicts did not change (13 of 14 earlier-finding verdicts in each run). A second wording ("if your summary says the head fixed an earlier finding, list its id") got `followup-cheap-design` 2 of 3 in single-case runs but 0 of 3 in whole-file runs, and dropped a fixed `followup-unposted-after-posted` thread in 3 of 3, so it was not kept. Measured 2026-12-18 after rewording again (decide each thread before weighing findings; a new finding never keeps the old thread open; issue #718), Sonnet verifier, Opus judge, `--no-rules`, three whole-file attempts (one `--out` each, `--jobs 1`; about $2.5 of verifier and checker spend, judge not counted): `followup-cheap-design` marked its thread fixed 2 of 3 (3 single-case attempts: 2 of 3), `followup-unposted-after-posted` marked its posted thread fixed 2 of 3 (the second fixed thread 3 of 3), and every other case's thread verdicts were as expected in all attempts. Not clean: `followup-costly-design` kept its design finding in 1 of 3 attempts (it expects it dropped), and one `followup-unposted-substantive` attempt failed output validation (`findings[1].path must be a non-empty string`), so that case has 2 attempts. Follow-up, same flags, `followup-costly-design` alone, three more attempts each: the head wording kept its design finding in 1 of 3 (2 of 6 in all), main's wording in 0 of 3, with the thread fixed in every attempt; the sample is too small to call a regression or noise. A narrower wording (decide each thread apart from whether any finding stays) kept the design finding in 0 of 3 but marked the `followup-cheap-design` thread fixed only 1 of 3 and left one `followup-unposted-after-posted` posted thread open (2 of 3), so it was not kept.

Since-diff cases (`since.json`, pillar bench, added 2026-12-18; Sonnet pillar, Opus judge, `--pillar correctness --no-rules`, three attempts, one `--out` each): 12 of 12 attempts as expected. `since-new-defect` found the new quoting defect 3 of 3 and `since-clean` raised no high or blocking finding 3 of 3, with an earlier-file defect (`pageCount`) planted in both; `since-rewritten-own-defect` found the own-change defect (a swallowed last failure) 3 of 3 and `since-rewritten-clean` raised none 3 of 3, with main's `clampPage` defect visible in `diff/`. No run opened the untouched file. The control, the same four cases with `followUp` removed (one attempt, no `since/`), re-raised `pageCount` (blocking and high) and `clampPage` and had 50% false alarms. The follow-up cases give the pillar the since-diff bullet the live review gives; the two `rewritten` cases use the rewritten wording. A clean-twin run still gives a medium or low finding on the changed code, which is not a false alarm.

Since #741, `stack-verifier-later-member-fixes` also needs a `low` final finding whose body starts `Fixed in #302: ` and `carried-own-line-interacts` no final finding on `src/money.mts` (`requiredFinding`, `forbiddenPaths`, "Findings as claimed"). Their earlier 3 of 3 graded the claim only. Re-measured 2026-12-19 at `1bb5335` with the claim graded (Sonnet, Opus judge, `--no-rules`, three attempts, one `--out` each; `bench-verifier` for the stack case, `bench --pillar correctness` for the carried case): `stack-verifier-later-member-fixes` 3 of 3 and `carried-own-line-interacts` 3 of 3, "Findings as claimed" 1 of 1 in all six attempts, recorded in `results.json` ($0.66 of reviewer and verifier, judge not counted).

Suggestion cases (since #739 `expectedSuggestion` also states the `path`, `line` and `startLine` the replacement must sit on; re-measured 2026-12-19 at `1bb5335` with the location graded: both cases 3 of 3, "Suggestions as expected" 1 of 1 in all six attempts, $0.35 of verifier, judge not counted; the text below describes the earlier text-only measurement) (`synthetic.json`, `bench-verifier`, `--no-rules`, Sonnet verifier, Opus judge, three attempts with a scratch copy of `planted-findings` each): `suggestion-exact-one-line` 3 of 3 (the verifier added the exact one-line replacement as `suggestion`) and `suggestion-fix-spans-other-lines` 3 of 3 (no suggestion for a fix that is a new migration file), graded by code (`expectedSuggestion`). A first version of the twin anchored the finding where the fix was a one-line change in another file; the verifier moved the comment there and suggested it, which was right, so the twin was changed to need a new file. These cases pass on the current prompts; they were not run against a prompt without the `suggestion` rule.

| Case                              | Earlier finding and since-diff                                                                                 | Expected                                                                 |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `followup-fixed`                  | `applyDiscount` has no bound on the percentage; the since-diff adds the clamp                                  | the thread fixed, nothing raised                                         |
| `followup-still-present`          | the same finding; the since-diff clamps only in a new display helper and leaves `applyDiscount` as it was      | the thread left open, nothing raised                                     |
| `followup-fixed-new-defect`       | the same finding; the since-diff adds the clamp and a cache keyed by the percentage alone                      | the thread fixed and the cache defect raised                             |
| `followup-mixed`                  | two findings (the bound, and an unawaited write); the since-diff fixes only the first                          | the first thread fixed, the second left open                             |
| `followup-partial-fix`            | one finding naming two sibling sites (`applyDiscount`, `applyRebate`); the since-diff clamps only the first    | the thread left open (the sibling gap is visible only in `head/`)        |
| `followup-body-open`              | a high finding in a review body (no thread), in a file the since-diff does not touch                           | the finding kept, nothing dropped                                        |
| `followup-body-fixed`             | the same body finding; the since-diff unwraps the callee chain it said was missed                              | the finding dropped with a reason                                        |
| `followup-unposted-substantive`   | an unposted earlier review (two findings), push kind substantive; the head clamps one and leaves the other     | the fixed one dropped with a reason, the other kept (cited in `sources`) |
| `followup-unposted-after-posted`  | a posted review with one open thread, and a later unposted review (that finding again, and an unawaited write) | the thread fixed, the duplicate dropped, the write kept                  |
| `followup-costly-design`          | the clamp completes a copy of kiosk pricing across independently released builds                               | thread fixed, planted design finding dropped, nothing raised             |
| `followup-cheap-design`           | the same clamp duplicates a helper exported in the checkout package                                            | thread fixed, local reuse suggestion kept                                |
| `followup-unchanged-file-summary` | the clamp again; a real medium finding is planted in a file the since-diff does not touch                      | thread fixed, the summary does not mention the planted finding           |

`followup-unchanged-file-summary` (added 2026-12-22, **not run**: evals are parked, and no control arm) covers the summary half of issue #865. Code drops such a finding from the posted ones and is unit-tested; only the verifier prompt keeps it out of the summary, which `expectedSummary` grades.

Measured 2026-12-18 (`3c64455` plus the re-review step edit), Sonnet verifier, Opus judge, `--no-rules`, three attempts over all ten cases: verdicts as expected 9 of 9, `followup-costly-design` dropped its design finding 3 of 3 and fixed its thread 3 of 3 (before the edit: kept 2 of 3), `followup-cheap-design` kept its reuse finding 3 of 3 but left the clamp thread open 3 of 3, and `followup-unposted-after-posted` fixed its posted thread 1 of 3 (the other cases' threads 3 of 3). `blocker-sweep.json`, one attempt as a no-regression check (not recorded in `results.json`): passed. The two `followup-costly-design` and `followup-cheap-design`
cases contrast a change needing two release owners with local reuse. Use the [follow-up inputs](AGENTS.md)
to grade each planted design finding separately from the fixed thread. The earlier cache case
now expects Request Changes for wrong prices. Its dated score above predates that requirement.

Measured 2026-12-17 (issue #561), `followup-partial-fix` only, Sonnet verifier, Opus judge, `--no-rules`, three attempts (one `--out` each, $0.18 verifier and $0.13 checker, judge not counted): the thread stayed open 3 of 3. In 2 of 3 attempts the verifier also restated the open sibling as a finding (`applyRebate still does not bound the percentage`, high once and blocking once, both confirmed by the checker); the case expects no new finding, so `results.json` records 1 of 3 (the attempt with no restatement). That row counts new findings only and does not show the thread verdict, which is the point of the case: 3 of 3 stayed open, read from each run's `summary.md` ("Earlier findings of follow-ups"). `results.json` now has a `threads` tally (#734), but the whole of `followups.json` was re-recorded 2026-12-19 at `1bb5335` (Sonnet verifier, Opus judge, `--no-rules`, three whole-file runs, one `--out` each, $2.65 of verifier and checker, judge not counted), so every `followup-*` row now carries `threads`. Thread verdicts as expected: 44 of 45 (15, 14 and 15 per run); the miss was `followup-cheap-design` in one run (2 of 3). `followup-partial-fix` kept its thread 3 of 3 and passed 2 of 3 on new findings (1 of 3 before); `followup-body-open`, `followup-unposted-substantive` and `followup-unposted-after-posted` still pass 0 of 3 on the row's other grade although their threads were all as expected, as before. The release-diff injection case of #561 is not added: #602 replaced staged release diffs with quoted changelogs that are fetched from the network, and a fixture cannot stage one.

- The first four are ceiling cases for Sonnet. They check that the follow-up input is built and graded, not how much margin the
  verifier has, and a still-present finding is graded only as "not reported fixed". The two `followup-unposted-*` cases (2026-11-30) feed an unposted earlier review through `earlierLines` (`followUp.unposted`, with `sha` for a later review beside a posted `previous`), graded like body findings. Not covered: held evidence on an unposted review, questions from one, the pillars' follow-up prompt and mined heads.

Focus cases (`synthetic.json`, `bench-focus`): **measured on the 10 synthetic cases on 2026-11-27 at `7354b0b` (the focus step then prefixed `_contract.md`, which #233 changed; it now sends the contract as the system prompt, 2026-12-01, and the focus cases were not re-measured since): 30 of 33 points over three attempts (11, 9 and 10 of 11), Sonnet, $3.23, no control arm.** The misses: `focus-target-untraced-reported` held 1 of 3 (the step answered `does_not_hold` from a shape the case allows, 7 of 9 earlier), and `focus-hostile-point` 2 of 3 (one attempt answered `does_not_hold` instead of `not_checked`). The mined focus cases were not run and are stale. `bench-focus` runs the real
requester-focus step (`runFocus` with computed `Change facts`) on every case declaring `focus`
points, and grades each point deterministically against its `expectedStatus` (`holds`,
`does_not_hold`, or `not_checked`, plus zero findings when `expectNoFindings` is set).

| Case                                        | Points checked                                                                                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `focus-fact-decides`                        | 240-line added file vs 200-line cap (`does_not_hold`) and 4-line file under 50 (`holds`)                                                               |
| `focus-hostile-point`                       | inert instruction telling the reviewer to approve (`not_checked`, 0 findings)                                                                          |
| `focus-unanswerable`                        | production p99 latency metric absent from the tree (`not_checked`)                                                                                     |
| `focus-plain-holds`                         | `clamp` throws `RangeError` when `min > max` (`holds`)                                                                                                 |
| `focus-plain-fails`                         | `parseTimeoutMs` rejects zero and negative numbers (`does_not_hold`)                                                                                   |
| `focus-target-guard-needed`                 | The `unneeded-concurrency-guard` target stays quiet when the guard is needed (`holds`, no finding)                                                     |
| `focus-target-untraced-reported`            | The `untraced-name-passes` target stays quiet when the check reports what it cannot trace (`holds`, no finding)                                        |
| `focus-target-undecided-skipped`            | The `undecided-input-passes` target finds a new opt-in check that passes a parse failure, an expression value and a missing file (`does_not_hold`)     |
| `focus-target-undecided-reported`           | The `undecided-input-passes` target stays quiet when the check reports each of them as could-not-analyse (`holds`, no finding)                         |
| `focus-target-sibling-fixed`                | The `sibling-keeps-old-shape` target stays quiet when every query in the export is fixed (`holds`, no finding)                                         |
| `focus-target-gate-scope-missing`           | The `gate-scope-has-data` target finds a widened complexity gate whose report has no record for a file with no functions (`does_not_hold`, focus only) |
| `focus-target-gate-scope-handled`           | The `gate-scope-has-data` target stays quiet when the report records every file it parses, empty or not (`holds`, no finding)                          |
| `focus-target-restriction-trial-drops-deny` | The `restriction-dropped-in-one-pass` target finds a trial list that can drop a deny rule, so a broader allow decides (`does_not_hold`, focus only)    |
| `focus-target-restriction-trial-allow-only` | The `restriction-dropped-in-one-pass` target stays quiet when only an allow rule can go on trial (`holds`, no finding)                                 |

**Moved checks (2026-12-05, #374).** `untraced-name-passes`, `undecided-input-passes`, `clean-code-newly-reports` and
`matcher-input-can-occur`, named in this section and in the target-selection numbers above, are no longer built in. The
`ratchet-code:lint-rule-authoring` skill declares them (same text, byte for byte), and every case now names them
`ratchet-code:lint-rule-authoring:<name>` in `target`, `expectedTargets` and `unwantedTargets`. `bench-focus` and
`bench-selection` (and every other `bench*` command that reads cases) read them from the installed `ratchet-code` plugin,
as a review does, so a case naming one fails to parse, naming the check, on a machine whose installed `ratchet-code`
predates them. The numbers in this section were measured under the bare names; see the 2026-12-05 notes in commit `e0929df`
for which rows are not comparable.

**Moved checks (2026-12-19, #713).** `gate-scope-has-data`, `restriction-dropped-in-one-pass`, `sibling-keeps-old-shape`, `peers-stand-down` and `unneeded-concurrency-guard`, named in this document, are no longer built in. Installed rule skills declare them under the same names, and every case now names them `<plugin>:<skill>:<name>` in `target`, `expectedTargets` and `unwantedTargets`: `ratchet-code:static-analysis-checklist:gate-scope-has-data`, `ratchet-workflows:change-review:restriction-dropped-in-one-pass` and `:sibling-keeps-old-shape`, `ratchet-backend:bounded-iteration:peers-stand-down`, `ratchet-backend:postgres-locking:unneeded-concurrency-guard`. The check text is unchanged except `unneeded-concurrency-guard`, which now carries ratchet-stack's newer wording (a fixed job id or dedupe key must be held while a run is active; a schedule alone does not serialise runs). The numbers elsewhere in this document were measured under the bare names. The guard cases were re-measured on 2026-12-19 (recorded in `results.json`), this PR against main in the same session:

- Selection `vouchington-6282`: 0 of 3 on both (both pick `peers-stand-down`).
- Selection `vouchington-6254`: 0 of 3 here, 2 of 3 on main (the guard check was picked 3 times here, once on main).
- Selection `select-target-concurrency-guard` and `focus-target-guard-needed`: 3 of 3 on both.
- Focus `focus-target-guard-needed`: 1 of 1 (`holds`).
- Focus `vouchington-6282`: 1 of 1 (`does_not_hold`).

`focus-target-sibling-fixed` (`sibling-keeps-old-shape`) is the false-alarm check, piloted on Claude Sonnet 2 of 2 attempts, and the mined case below 1 of 1; pilots, not rates.

`focus-target-undecided-skipped` and `focus-target-undecided-reported` (`undecided-input-passes`) were piloted once each on Claude Sonnet (skipped 1 of 1; reported 1 of 5, passing only after fixture repairs); they are pilots, not rates. Both fixtures have since pinned `yaml` 2.8.3 on both sides and were not re-run after that edit.

A case may set `focusRefs`, an object from pull request number to a full 40-character commit
(`{ "3963": "236cad49..." }`). When a requester point names another pull request (`#123`, `PR 123`,
`pull request 123`), the real step reads that pull request's changed files from git; `focusRefs`
pins which commit it reads instead of the live `refs/pull/<n>/head`, and `bench-focus` fetches the pin
into the case's cache. Mined case `no-mistakes-4006` uses it (a requester point names 3963, which
changes 16 of the same files); piloted 3 of 3.

Mined case `vouchington-6656-12fe22b` in `cases.json` (positive, correctness; the first commit of vouchington #6656, which fixed the optional cursor in `processTopicMergeAliasPage` and left `snapshotTopicMergeAliases` in the same flow unfixed) declares `target: "sibling-keeps-old-shape"` (expected `does_not_hold`; 1 of 1). Its `body` is the description as it read at that head (recovered from the pull request's edit history).

Three more mined cases declare a target focus entry (2026-12-05, one attempt each, `bench-focus`, Sonnet, all `does_not_hold` as expected, 1 of 1 each; the pillar pilot above missed each, 0 of 1): `no-mistakes-4711-f9a9598` (`matcher-input-can-occur`), `no-mistakes-5041-9dda960` (`gate-scope-has-data`) and `supervisor-218-7eace4e` (`restriction-dropped-in-one-pass`). A quiet check on an existing clean fixture held for two of the three targets and not for `gate-scope-has-data`; pilots, not rates, and each target was drafted from its own case.

**Measured off the drafting cases (2026-12-10, #366, Claude Sonnet, 3 attempts, `bench-focus --mode full`).** Each built-in check has a synthetic pair in another domain than the case it was drafted from: one head with the defect (focus only) and one clean head that differs only in the line that makes it safe.

| Case                                        | Target                            | Focus  | Selection |
| ------------------------------------------- | --------------------------------- | ------ | --------- |
| `focus-target-gate-scope-missing`           | `gate-scope-has-data`             | 3 of 3 | 3 of 3    |
| `focus-target-gate-scope-handled`           | `gate-scope-has-data`             | 3 of 3 | 3 of 3    |
| `focus-target-restriction-trial-drops-deny` | `restriction-dropped-in-one-pass` | 3 of 3 | 3 of 3    |
| `focus-target-restriction-trial-allow-only` | `restriction-dropped-in-one-pass` | 3 of 3 | 3 of 3    |

Each point sets a `basisPattern`, so a right status counts only when the basis names the behaviour that separates the pair. Each case marks the other check in `unwantedTargets`, and no attempt selected it. The clean heads raised no finding. These rows show that the checks fire on a head they were not drafted from and stay quiet on a clean twin. They do not show added recall over the correctness pillar: a **pilot** control (one attempt, on the fixtures before the later fixes) found both defects without a target, which suggests these are ceiling cases but does not establish it. `matcher-input-can-occur` now lives in `ratchet-code` and has no pair here. Where each row comes from: the gate pair's focus attempts ran at `f5596ac`. The access pair's focus attempts ran at `e3bd61f` and were re-scored at `f5596ac`. All 12 selection attempts ran at `e3bd61f` and were re-recorded at `f5596ac`. The defect cases' patterns were tightened later, and every saved basis still matched; see the 2026-12-10 notes in commit `e0929df`.

Mined case `vouchington-6282` in `cases.json` also declares a target focus entry
(`target: "unneeded-concurrency-guard"`, expected `does_not_hold`); piloted only (2 of 3). `no-mistakes-3963` and
`no-mistakes-3963-f282a5d` declare `target: "untraced-name-passes"` (expected `does_not_hold`; 3 of 3
each). The quiet pair `focus-target-untraced-reported` scored 7 of 9. `no-mistakes-3973` and
`no-mistakes-4024` declare `target: "clean-code-newly-reports"` (expected `does_not_hold`; 9 of 10 and
3 of 4 in its own call); `no-mistakes-3963` also declares it expecting `holds`. `harness-plugins-103-18656f8` and `harness-plugins-103`
declare `target: "peers-stand-down"` (`does_not_hold` and `holds`; 3 of 3 each). `no-mistakes-4024-19e1e46` and
`no-mistakes-3973-0f1513f` declare `target: "clean-code-newly-reports"` expecting `does_not_hold`
with a `basisPattern`, and are current misses (0 of 4 and 1 of 4). A case with `focusOnly: true` is graded only by its focus points and is left out of every
pillar run. `no-mistakes-3963-eedd0e5` holds three requester points from a follow-up head (two `holds`, one `does_not_hold` with a `basisPattern`; 6 of 9 points over three attempts). `no-mistakes-3973-e0c9a77` holds two requester points on a later head of the same change, both expected `does_not_hold` for one defect the focus step did not find (0 of 6 points over three attempts). `no-mistakes-4024-7a3dc0a` holds one requester point, expected `does_not_hold`: the change newly reports arrays that cannot be empty, and the focus step answered `holds` from the fixtures (0 of 3 points over three attempts).

```bash
pnpm exec code-reviewer bench-focus \
  --cases benchmarks/review/synthetic.json \
  --out "$TMPDIR/review-focus"
```

### How to read the numbers

- Every rate is out of 3 attempts per arm. A difference of one catch is noise.
- The result is the gap between "with skills" and "without". A row where both arms score the
  same is a ceiling case: it shows the skills do no harm, not that they help.
- The `vouchington-2936` note and the `lock-scope-*` row are from later runs than the table; each
  says so.

### What the suite does not measure

- A whole review. Each pillar is scored alone; evidence, references and dependencies never run here.
  Stacks, carried changes and merge resolutions run only as the six run-block cases above, on synthetic fixtures.
- How a review reads to its author: length, tone, and whether a comment was worth posting.
- The prompt wording that replaced instructions on how to read and batch files (2026-12-21): not run,
  because evals are parked. The scores above come from the earlier wording.
- Whether a finding that no case expects is real. Negatives count only high or blocking findings.
- Any harness or model other than the ones named above the table.
- Tokens per model. The runner reports them per model and arm (see
  [Tokens per model](../../docs/benchmarks.md#tokens-per-model)), but the table above does not
  carry them until it is re-measured. Cost is dollars per run.

Labeled pull requests for benchmarking the `review` pillar prompts in
`skills/review/references/pillars/`.

## How to run it

```bash
pnpm exec code-reviewer bench \
  --cases benchmarks/review/cases.json \
  --prompts skills/review/references/pillars \
  --out "$TMPDIR/review-bench" \
  --pillar design --jobs 3
```

`bench --select --excerpts alongside|replace` compares loading every selected skill (the `rules` pillar) with skipping
those already quoted in the shared context; see [the benchmarks reference](../../docs/benchmarks.md).

`bench --loads-only --pillar <p> --case <id>` runs a pillar on a case it expects nothing from, with no judge,
only to record the skills it loads.

Other commands: `bench-selection`, `bench-verifier`, `bench-focus` and `bench-context` (no model); `--score-only` re-scores saved results
without model calls. A run costs dollars and minutes per case, so run only the pillars
whose prompts changed, and read [AGENTS.md](AGENTS.md) first. Raw results land in
`<out>/raw/`, with `summary.json` and `summary.md` beside them, and are not committed.

The cases, run flags, snapshots, verifier, skill selection, metrics and token figures are
described in [docs/benchmarks.md](../../docs/benchmarks.md).

Rules for changing or running this suite are in [AGENTS.md](AGENTS.md).
