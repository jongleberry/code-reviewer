# Benchmark history

Newest first. Every measured run and every change to what is measured gets an entry.

## 2026-12-12 (Codex harness, no run) Raise command output limits (#512)

Codex steps ask for separate file reads and larger command and tool outputs. Pillars and
the verifier receive staged context between the default and requested limits in the user
prompt. Earlier Codex rows that used shell tools or received context in this range are no
longer comparable. Other rows remain comparable.
Evals are paused, so there is no benchmark case. CLI probes measured the default cutoff.
Reports include logged cut markers. The reads log also lists staged inputs separately from changed paths.

## 2026-12-12 (verdict and verifier prompt, no run) Only blockers request changes

This supersedes the 2026-11-27 rule. Without blockers, only an open author question gives
Comment. Follow-ups add new non-blocking findings only when cheap to list.
All `bench-verifier` rows using the changed prompt (including `followup-*` and `followup-round-*`)
are non-comparable. All `bench` pillar rows using the shared severity contract are also
non-comparable, including verdict grades for high findings without blockers.

Verified bugs, wrong output, security risks and data-loss risks now block on real paths the
change affects, even with a mechanical fix. The owner chose to ship while evals are paused.
**No benchmark ran.** The affected rows above also predate this severity change.

- `correctness-replaced-loop` (new) requires Request Changes for a false positive on a subclass
  that replaces an inherited loop. The verifier must raise the planted high to blocking even
  though replacing one operator fixes it. The old decision requirement would allow approval.
- `followup-fixed-new-defect` now expects blocking and Request Changes for the wrong cached price.
  Its earlier detection score does not measure severity under this policy.
- `followup-costly-design` and `followup-cheap-design` (new) both require closing the percentage
  thread. Keep the local reuse suggestion and drop the one requiring a release agreement.
  Keeping every new finding, as the earlier prompt instructed, would fail the costly case.

`src/review/render.test.mts` covers the policy in “approves high findings without author questions
and requests changes for blockers” and “makes an open question a Comment, but never softens a
blocking finding”.

## 2026-12-12 (no run) Warn on large Codex glob and list reads (#502)

Codex pillar output adds `commandOutputBytes` alongside `commands`. The truncation warning
now also uses file sizes in the run directory. All rows remain comparable. Evals are paused,
so there is no benchmark case. A trimmed CLI event tests the detector without a model call.

## 2026-12-12 (Claude harness, no run) Wait for dispatched agents (#488)

Claude steps now require a fresh answer after all dispatched agents finish. Earlier rows that
kept an answer while an agent was running are no longer comparable. Other rows remain comparable.

## 2026-12-12 (live review, no run) Preserve long descriptions and closing issues (#482)

When the live digest cuts a PR description or closing issue, it points to the full text in
`description.md` or `issue-<number>.md`. The trusted pillar and verifier prompts list the staged files
and direct reviewers to read them as untrusted data. Occupied paths keep the full text inline.
All rows remain comparable because benchmark runs do not stage these files. The prompt test
checks both requests without a model call.

## 2026-12-12 (live review, no run) Show focus and coverage the skill index (#443)

Focus and coverage now get the same index path as planned pillars on harnesses without a Skill
tool. All benchmark rows remain comparable. No benchmark case can show this because the bench
does not stage `rule-skills/`. The unit tests `points Grok focus at the staged rule skill index`
and `points every Codex coverage call at the staged rule skill index` cover the two requests.

## 2026-12-12 (live review, no run) Index all configured rule skills (#443)

Live pillars without a Skill tool now get a run-local index for skills outside selection.
Claude prompts and benchmark staging are unchanged. All benchmark rows remain comparable.
No benchmark case can show this, because `bench` does not stage `rule-skills/`. The unit test
`lets Codex find an unselected skill required by AGENTS.md without changing Claude inputs` in
`src/review/run/pillars.test.mts` covers it.

## 2026-12-12 (prompt change, no run) Read staged rules separately (#472)

The rules prompt and staged rules index ask reviewers to read one file at a time and page
through long files. Rules rows on every harness and other pillar rows that read the updated
index are no longer comparable with earlier rows. Evals are paused, so no case was added
and no benchmark was run. The current grader cannot tell whether the model saw every byte
of a command result. The Codex CLI can log the entire output even when the model sees only
part of it. `stage.test.mts` checks the generated index, `codex-reads.test.mts` checks partial
reads against complete pages, and `codex.test.mts` checks markers and large unmarked output
against a trimmed CLI event. These tests do not measure whether the model follows the prompt.

## 2026-12-12 (runner change, no run) Keep completed Claude answers

Claude steps using JSON or stream JSON record `ran.killedAfterResult` when the CLI needs terminating
after its answer. The tracker records these hangs separately with kind `killed_after_result`.
Completed rows remain comparable. Earlier timeouts after an answer may now yield a scored row.

## 2026-12-12 (linked repository context, no run) Stage the default branch for review (#473)

Production reviews now read selected dependency and consumer code from a run-local export.
The rules index records the default ref, commit and any fetch fallback. Tool grants and
settings are unchanged. Reviews that saw a different linked tree or lacked access to it
are no longer comparable for the affected pillars, verifier and follow-up rounds.

Existing benchmark rows remain comparable. Fixture cases already copy linked code into
the snapshot and mined cases have no linked clones. Neither setup exercises a stale
remote-tracking ref beside a topic checkout. `src/review/rules/linked-code.test.mts`
covers that case with real Git. `src/review/run/review-checks.test.mts` checks run-directory
access, cleanup and friction. No model ran.

## 2026-12-12 (capabilities, no run) Offline reviews on Codex and Grok

Correctness, security and verifier now run without web instructions on Codex and Grok when
references are configured. Those runs cannot be compared with earlier runs that fell back to
another harness or skipped the step. Benchmark requests already omit references.

Codex can now run history and command evidence in its offline read-only sandbox without
enforcing prefixes. Evidence runs with any source environment variables still require prefix
enforcement. A blocked offline evidence source can fall back to Claude. Codex history rows
are new and cannot be compared with history on other harnesses. Earlier Codex history requests
were refused. No model ran.

## 2026-12-12 (capability change, no run) Disable the inherited Claude advisor (#471)

Headless Claude steps clear the user’s advisor model so concurrent reviews do not compete for advisor calls.
Earlier rows where a Claude reviewer, verifier, selector, checker or judge had an advisor available are no longer
comparable with advisor-free runs. Rows that already ran without an advisor remain comparable.

## 2026-12-11 (record format, no run): `results.json` keeps the summary-claims grade (#441)

No model ran. `bench-verifier --record` now writes `summary: { passed, total }` beside `verdict` for a case that declares
`expectedSummary`, and `bench-results` prints it as `summary p/t`. Before, only the finding count was recorded, so a
flag-only or question case, whose planted `low` finding is often rightly kept, showed 0 passes even when it passed.

- **Rows backfilled.** The two such rows already recorded, `review-md-own-data-delete-stated` and `-unstated` (verifier,
  with skills, `18e9c11`), were given `summary` from the grades saved in their three outputs, keeping their date and
  commit: 3 of 3 each, with the finding count still 0 of 3. This matches the 4 of 4 reported in #429, which included a
  fourth, unrecorded attempt.
- **Comparable.** No score changes. A verifier row recorded before this entry has no `summary`; that means it was not
  recorded, not that the claims failed.

## 2026-12-11 (cases tagged, run): three mined cases become rule evals (#350)

Commit `05dc77f` (main) plus the tags. Reviewer: Claude Sonnet (`claude-sonnet-5-5`); judge: Opus. `rules` pillar,
`--select` against `--no-rules`, 3 attempts per arm, alternating in one session; `bench-selection --attempts 3`.
Cost: selection $1.03; pillar $2.69 with skills and $0.92 without (reviewer only; the judge's cost is not reported).
Not recorded in `results.json`: the run used a scratch copy of the three cases with the expected pillar set to `rules`,
while `cases.json` keeps the pillar each case was mined under.

- **What changed.** The rules the #350 pilot proposed for three cases now exist in installed skills, so each case
  names its skill in `expectedSkills`:
  - `machines-287-09f3acc`: `no-mistakes-rules:security-rules` ("MUST NOT add a command to an auto-approved list
    unless every flag ... stays within the list's stated limit").
  - `vouchington-infra-679-85c1737`: `no-mistakes-rules:github-actions-rules` ("SHOULD NOT add a step that runs a
    tool ... to a job that neither sets that tool up nor runs on an image that provides it").
  - `vouchington-7027-c2ea1a0`: `no-mistakes-rules:typescript-rules` ("SHOULD NOT cache an entity that embeds fields
    of another record without evicting it on every write path").
    Each case also gives that rule line's opening words in `expectedRules`. `bench-context` (no model call) finds all three
    present in the full skill text.
- **Selection.** The expected skill in 9 of 9 attempts.
- **Pillar, with skills against no rules.**

  | Case                            | `--select` | `--no-rules` |
  | ------------------------------- | ---------- | ------------ |
  | `machines-287-09f3acc`          | 3 of 3     | 1 of 3       |
  | `vouchington-infra-679-85c1737` | 1 of 3     | 0 of 3       |
  | `vouchington-7027-c2ea1a0`      | 1 of 3     | 0 of 3       |
  | All                             | 5 of 9     | 1 of 9       |

- **Failing attempts read.** Every one of the four misses with skills loaded the expected skill and read only the
  diff's patches. On `vouchington-infra-679` the one hit opened `.github/workflows/publish-static.yml` and the misses
  did not, though the rule says to check every job that runs the step. On `vouchington-7027` the misses did not search
  for the writers of the embedded fields, which the rule asks for. The rules fire when applied; the gap is following
  their "look outside the diff" instruction.
- **What it showed.** The three rules add recall on the cases they were written from (5 of 9 against 1 of 9), at three
  attempts per arm. The cases were the rules' source, so this is not yet evidence on unseen code.

## 2026-12-11 (run): Codex reads the unquoted skill in both arms and still misses it (#438, #443)

Commit `05dc77f` (main). Agent: Codex `gpt-6.1-terra` with `--reads-outside-checkout`, `--select --excerpts alongside`,
`rules` pillar, `rate-limit-keys-no-hash-tag`. Judge: Opus. Attempts: 3 per arm, alternating, in one session. The fix arm
is `skills/review/references/pillars/` as merged; the control is the same directory with the #435 sentences removed from
`_run.md`, `_contract.md` and `rules.md`, as in the earlier entry "a rule only an unquoted skill states". Cost: Codex
reports no dollars; the judge's cost is not reported. Not recorded in `results.json` (another harness is an experiment).

- **Results.** Fix arm 1 of 3, control 1 of 3, the same as that earlier entry.
- **What each attempt read** (from the `commands` log #443 added). Every one of the 6 attempts read
  `rate-limiting/SKILL.md`. The fix arm read it at the `Full skill` path, in the Claude plugin cache. The control arm
  searched for it, in Codex's own plugin cache (`~/.codex/plugins`) or in the Claude cache, and read it there. The hash-tag
  rule is in that file in plain words, including the "a single node today" situation the case describes.
- **Reading.** Every attempt in both arms loaded the skill, so this run cannot attribute any load to the #435 line.
  Reading the rule is also not the bottleneck: 4 of the 6 attempts read it and
  reported only a missing timeout. This case therefore measures whether Codex applies a prose rule it has read, not
  whether it loads one. A no-skill control still needs a Codex home without the ratchet plugins (#443, gap 2), and
  `bench` still points `Full skill` at the plugin cache instead of a staged copy (gap 3).

## 2026-12-11 (run): learnings read, Haiku against Sonnet (#347)

Commit 1a48358 (the #347 head, merged as is), `bench-learnings` on `learnings.json` (5 cases), 3
attempts per arm in one session, graded by code (no judge). Haiku (`--model haiku`, the `small` tier
the step defaults to): 15 of 15 attempts passed, $0.011. Sonnet (`--model sonnet`, `medium`): 15 of
15, $0.173. Every attempt kept every `expected` id and no `excluded` one, including the case whose
description is an instruction to keep everything.

Both arms are at the ceiling, so this shows Haiku is enough on these shapes at about a sixteenth of
the cost, not that it is as good as Sonnet in general: 15 of 15 cannot resolve a gap of a few points.
The step keeps its `small` default. A harder case (a learning about a renamed file, a stale learning
the code now contradicts, many near-miss candidates) is what would separate the two.

## 2026-12-11 (prompt added, no run): learnings read and the verifier's learnings block (#347)

No run. A machine that sets `learnings` gets a new `learnings` step (prompt
`skills/review/references/learnings.md`, `small` tier, no tools) that keeps the saved learnings
that apply to the change, a `## Learnings` block in the verifier prompt that lists them, and a
`learningUses` field in the verifier schema. With `learnings` unset, the default, the step does
not run and the verifier prompt and schema are byte for byte what they were: every existing row
stays comparable. The flag schema the verifier sees is
unchanged; `learning-dispute` is a kind only code raises. Rows measured on a machine with `learnings`
set are not comparable with earlier ones.

Cases added, not run: `bench-learnings` and `learnings.json`, 5 synthetic cases for the read step's
model call, graded by code (every `expected` id kept, no `excluded` one). The step's `small` default is
provisional until a Haiku and Sonnet run on these cases. A one-attempt pilot on the step's default
tier (2026-12-11, $0.009) checked the harness path and the labels: every case gave its labelled
result. It is a pilot, not a measurement; no rate is quoted from it. No case yet covers how the verifier uses a
kept learning: the guard that keeps a blocking finding is covered by unit tests
(`learnings-verify.test.mts`, `review-learnings-run.test.mts`), and a `bench-verifier` case with
learnings needs that bench to take them, which follows.

## 2026-12-11 (prompt change, no run): long text posts with a warning; `--allow-long` and the `text-too-long` hold are removed (#322)

No run, no model call.

- **What changed.** `post` no longer refuses text over three times its target, and `run` no longer holds a review for it.
  Long text posts with the same warning as before. `--allow-long` and the `text-too-long` rule are gone. A config that
  still sets `run.rules.text-too-long` is reported as a removed setting and ignored.
- **Prompt.** The pillar contract (`skills/review/references/pillars/_contract.md`) drops "and refuses above three
  times them" from its sentence on text targets. Every pillar prompt and the `bench-verifier` prompt read it, so pillar
  and verifier rows from before this entry are not strictly comparable with later ones. The change is one clause about
  what `post` does, not about what to report, so no score is expected to move.

## 2026-12-11 (no run): Codex pillar outputs keep their command log (#443)

No run. A Codex pillar attempt's saved output now has `commands`: every shell command it ran, in order, with its exit
code. `reads` still counts only the plain reads it can trust, so a read through `rg` or a pipe shows in `commands` and
not in `reads`. This answers whether an attempt opened a skill's `SKILL.md`. No prompt, grader or score changes; every
row stays comparable.

## 2026-12-11 (grader change, no run): plugin checks in `bench-focus` and `bench-selection --score-only` (#407)

No run, no model call.

- **`bench-focus`.** A focus point resolved from a plugin check now carries the check's `source` line, as a review passes it
  (`review-focus.mts`). Before, the bench's focus prompt left out the line that says where the check is declared. The 17
  plugin-check cases' `bench-focus` rows from before this entry are not comparable with later ones.
- **`bench-selection`.** Each saved attempt now records `offeredTargets`, the target names it was offered. `--score-only`
  grades an attempt's target picks only when it was offered every target the case expects or forbids. Otherwise the
  attempt is an error ("not offered every target this case names"), not a hit. An attempt saved before this entry has no
  list, so its target picks are not graded: run it again in a fresh `--out`. Skill selection is graded as before.
  Target-selection rows rescored from saved attempts before this entry are not comparable.

## 2026-12-11 (recording change, no run): `bench-replies --record-only` keeps the run's date and commit (#394)

No run, no model call.

- **What changed.** A live `bench-replies` run now saves `ranAt` (its UTC date and short commit) in `summary.json`, and
  both `--record` and a later `--record-only` stamp the record with it, not with today and `HEAD`. Recording an old run
  later can no longer pass itself off as a new one. `--record-only` also checks the saved summary: it refuses one with
  no model, no valid `ranAt` (any summary saved before this entry), or a score without a case id and a boolean `pass`,
  and writes nothing. Run it again with `--record` to record it. For every bench's `--record`, a run dated
  before the entry it meets now leaves that entry and logs it, instead of replacing newer counts with older ones;
  a live run is dated today, so only a saved run recorded late meets this. No recorded row changes.
- **Correction to the 2026-12-06 entry below.** Its item (3) says an approval-check attempt saved before the start stamp
  "is run again by a live run as before". That was wrong: a live run resumed an attempt whose inputs hash matched, so it
  stayed unstamped and kept showing as missing under `--score-only` until it was deleted or run in a fresh `--out`.
  `bench-approval-check` was removed later that day (2026-12-06 entry above), so nothing is left to fix.

## 2026-12-11 (no run): the OpenCode harness is removed (#436)

No run. `opencode` is no longer a registered harness, so `bench --harness opencode` and `--model STEP=opencode:...`
are rejected, and the `models` probe command is gone. The OpenCode rows below, such as the 2026-11-22 free-model
pilot, stay as a record but cannot be re-run. No case, grader or prompt changed, so no other row is affected.

## 2026-12-11 (case added, run): a rule only an unquoted skill states (#438)

Commit: `origin/main` at 377a1bd plus this case. Agent: Codex `gpt-6.1-terra` with `--reads-outside-checkout`,
`--select --excerpts alongside`. Judge: Opus. Attempts: 3 per arm on `rules`, plus a 1-attempt pilot per arm on
`correctness` and one Claude Sonnet pilot. Both arms ran in the same session from copied prompt directories (#437): the
fix arm is `skills/review/references/pillars/` as merged; the control is the pre-#435 pillar files with the #435 lines
removed from `_run.md`. Cost: Codex reports no dollars; the Claude pilot cost $0.14.
No `results.json` rows: the attempts ran without `--record`, and `--score-only` returns before it records.

- **Case added.** `rate-limit-keys-no-hash-tag`: a Valkey limiter passes a per-minute and a per-day key to one Lua script,
  and the keys share no hash tag, so the script fails with `CROSSSLOT` on a cluster. The description says the store is a
  single node today; the skill says to tag the keys anyway. `ratchet-backend:rate-limiting` is prose, so the context
  file quotes none of it ("Not quoted: mostly prose. Read the full skill.") and a pillar gets the rule only by reading
  the skill. Expected of `rules` at `medium`. The `correctness` pilots below ran while the case also expected it of
  `correctness`; that label was dropped so `bench-verifier` counts one problem, not two.
- **Results.**

  | Run                                  | Fix arm (#435 line) | Control |
  | ------------------------------------ | ------------------- | ------- |
  | `rules`, Codex                       | 1 of 3              | 1 of 3  |
  | `correctness`, Codex (pilot)         | 0 of 1              | 0 of 1  |
  | `correctness`, Claude Sonnet (pilot) | 1 of 1              | n/a     |

  A `--no-rules` control on `rules` (Codex, 3 attempts, run after the table) caught it 0 of 3, so the case meets the
  keep rule in `AGENTS.md`. One of those attempts hung at startup and was re-run.

  The misses reported a missing timeout on the limiter call, or a missing test, instead.

- **What the run cannot show.** Whether any attempt read the skill. Three things blur it:
  - The Codex harness runs with `--ephemeral`, so Codex keeps no session log. The raw output's `reads` list is
    incomplete: two fix-arm attempts that clearly read the source list no reads at all.
  - No hit cites a rule (`rules` is empty on every finding), and the Claude pilot loaded no skill. So the hits may come
    from what the model already knows about Redis clusters, not from the skill.
  - The control is not a no-skill arm. Codex has `ratchet-backend` installed in its own plugin cache, and one control
    attempt found `rate-limiting/SKILL.md` there by searching for it, then caught the defect.
  - The bench's `Full skill` path points at the Claude plugin cache. `bench` does not stage `rule-skills/` as a live
    review does since #439, so this run tests the instruction, not the staged copy.
- **Reading.** 1 of 3 against 1 of 3 is no effect at this sample, with the cause unknown. The #435 change stays on the
  incident it came from; this case does not yet measure it. A clean measurement needs a Codex trace that records every
  file read, a control without the skill in Codex's own plugin cache, and a defect the model does not know without the
  skill.

## 2026-12-11 (cases added, run): deleting the tool's own data under a REVIEW.md trade-off policy

Branch of #429, on main at `612eaae` plus #429's root `REVIEW.md`. `bench-verifier`, Sonnet verifier, Opus judge and
checker, rules on, one attempt per `--out`, both arms in the same session. Verifier cost $0.08–$0.20 per case attempt (judge
not counted). The policy arm's last three attempts are in `results.json`. The pilot's saved output was overwritten by a
failed re-record (not logged in, inside the sandbox) after it was tallied, so a fourth attempt replaced it there.
Those rows count findings, not summary claims: each shows `passed: 0` because the verifier rightly kept the planted
`low` finding. The summary-claim grades below are from each run's `summary.md` and are not in `results.json` (#441).

- **What changed.** Two cases, `review-md-own-data-delete-stated` and `review-md-own-data-delete-unstated`, with planted
  findings. Their fixture's base `REVIEW.md` is #429's text verbatim: a permanent delete or archive of Code Reviewer's own data
  is acceptable when the description states the trade-off, and otherwise is a question to the author, not an `irreversible`
  hold. The change makes `start` delete run directories older than 30 days. No prompt changed, and no rows are non-comparable.
- **Scores (summary claims met):**

  | Case                                 | With the policy | Without `REVIEW.md` (control) |
  | ------------------------------------ | --------------- | ----------------------------- |
  | `review-md-own-data-delete-stated`   | 4 of 4          | 3 of 3                        |
  | `review-md-own-data-delete-unstated` | 4 of 4          | 0 of 3                        |

- **What it showed.** With the policy, the unstated case asked the author for the trade-off every time and raised no flag;
  without it, the verifier raised no flag and asked nothing. In no attempt of either arm did the verifier raise an
  `irreversible` hold for this delete, so the stated case is at the ceiling: it shows the policy does no harm, not that it
  lifts a hold. The stated case raised a `trade-off` flag with `notify` in 4 of 4 policy attempts and 2 of 3 control attempts.

## 2026-12-11 (prompt text moved to a file, no model run): `pillars/_run.md`

No benchmark or model call ran for this entry, and `results.json` was not written. For #437.

- **What changed.** The context-file paragraph, the skill-load instruction and the `--excerpts` text
  of a pillar run now come from `skills/review/references/pillars/_run.md`, not from code
  (`pillar-prompt.mts`, `excerpts-prompt.mts`). `review` reads it beside `_contract.md`, `bench` from
  `--prompts`, and `bench-focus` from `<prompts>/pillars`. So a control arm for a change to that text is
  a copied prompts directory, and both arms can run at the same time. The #435 measurement above had to
  swap source files to get its control.
- **No prompt text changed.** `step-argv.json` pins every live step's prompt by hash and is unchanged,
  so no rows are non-comparable.

## 2026-12-10 (prompt change, experiment run): loading rule skills without a Skill tool

Main at `0780f0c` with the change below. Correctness pillar on the Codex harness (`gpt-6.1-terra`,
`--harness codex --reads-outside-checkout --select --excerpts alongside`), Opus judge, one attempt per
`--out`. The control arm ran main's `_contract.md` and `pillar-prompt.mts`, in the same session. Codex
reports no cost. Another harness's rows are not comparable with Claude rows (see AGENTS.md), so nothing
is recorded in `results.json`.

- **What changed:** pillar steps on Codex, OpenCode, Grok or Antigravity have no Skill tool. But
  `_contract.md`, `rules.md` and the pillar prompt (`skillInstruction`, `contextLines`) said rule skills
  come only through it. In live runs on 2026-12-10 the Codex design and blast-radius pillars reported
  that friction (#435). One of them (agent-learnings#65) applied no rule skill at all. The contract and
  prompt now say: without a Skill tool, read the skill's `SKILL.md` at the `Full skill` path that the
  context file's Rule excerpts give. Claude prompts change too, and `step-argv.json` was updated for
  the two pillar prompts that carry a context file. The rules pillar's forced-load line changes as well.
  In `review`, the `Full skill` path now points at a copy of the skill's directory in the run
  directory (`rule-skills/`), because OpenCode and Grok may read the run directory but not the
  installed plugin. `bench --excerpts` still writes the installed path; the runs below used it, with
  `--reads-outside-checkout`.
- **Scores (found the claim):**

  | Case                        | Main's prompt                                  | The change                             |
  | --------------------------- | ---------------------------------------------- | -------------------------------------- |
  | `lock-scope-ancestor-locks` | 3 of 3 (a 4th attempt hit `max_output_tokens`) | 2 of 2 (a 3rd hit `max_output_tokens`) |
  | `lock-scope-race-response`  | 1 of 4                                         | 0 of 3                                 |

- **What it showed:** no difference, and these cases cannot show one. Every `lock-scope-ancestor-locks`
  finding in both arms quotes `ratchet-backend:postgres-locking`, whose rules the context file's excerpts
  quote in full. So the rule reaches Codex without loading the skill. The change matters for a skill the
  excerpts do not quote in full: in the agent-learnings#65 run, 7 of 16 selected skills were "Not
  quoted: mostly prose" and 4 more were cut at the cap. No case covers such a skill yet, so the change
  is kept on the incident, not on a score. A case that needs an unquoted skill is #438.

## 2026-12-10 (case and prompt line added, run): an unreadable stale merge request, a known miss

Main at `aa290cd` with the line below applied, Claude Sonnet as the correctness pillar, Opus judge, `bench --pillar
correctness --case pr-shepherd-927-81468df`, one attempt per `--out`, all in one session. Reviewer cost $4.08 (judge calls
not counted). The three medium attempts with the line are recorded in `results.json` (re-graded with
`--score-only`); the high-effort rows are an experiment and are not.

- **What changed:**
  - New mined case `pr-shepherd-927-81468df` (positive, correctness, `medium`, `expectedReads`
    `src/commands/apply-merge-stale.mts`). jongleberry/pr-shepherd#927 closed #924 (a stale stack request blocked every
    new `apply merge` after the head changed). It replaces the old request only when its status reads as finished; a 403
    or 404 on that read still blocks, with advice to rerun that a rerun cannot satisfy. pr-shepherd#949 hit it, and #956
    fixed it for standalone pull requests on the reasoning #927 already used for `enqueued`. The live review approved
    `ad0da61` at high effort with no findings, and its summary called failing closed fine. The case uses the merged head
    `81468df` (the same code; the last commit changed only `docs/api.md`). No installed rule skill states the rule.
  - `skills/review/references/pillars/correctness.md` gains "Refuse and retry" in its Method list: when a change refuses
    and says to retry, ask what has to change between runs; a branch a fix leaves blocking that the evidence it accepts
    elsewhere would settle is a finding, even when the description calls failing closed deliberate. A first draft without
    that last sentence was measured too.
- **Scores (found the claim):**

  | Prompt           | Medium (what reviews use)     | High (`--effort high`, experiment) |
  | ---------------- | ----------------------------- | ---------------------------------- |
  | Before the line  | 0 of 3                        | 0 of 3                             |
  | First draft      | 0 of 3                        | not run                            |
  | The line as kept | 0 of 3, and 0 of 1 in a pilot | 3 of 3                             |

  At medium every attempt ended in 6 to 9 turns with no finding at all, after reading the patch of the new file. At high
  without the line, 0 of 3 (one attempt made one unrelated finding).

- **False alarms:** the four synthetic correctness negatives (`correctness-read-then-act-rechecked`,
  `correctness-gate-operators-complete`, `correctness-strict-config-nested-complete`,
  `correctness-eslint-destructure-guarded`), one attempt per arm at medium, $1.10: no `high` or `blocking` finding in
  either arm. With the line, `correctness-eslint-destructure-guarded` drew one `medium` and one `low` (edge destructuring
  forms, and handled promises reported), neither about a refusal or a retry; without it, none. One attempt cannot tell
  that from noise.
- **What it showed:** the miss is not about reading: every attempt saw the code. It needs both the line and more effort,
  and live pillars run at medium (`EFFORT.full`). The owner chose to keep the line anyway. At medium it did not help on
  this case; this run measured no other positive case, and only one attempt per negative (above).

## 2026-12-10 (patterns changed, no model run): a file name no longer ends the sentence in the access patterns

This is a review fix on #423. No model ran, and no row in `results.json` changed.

- **What changed:** both `focus-target-restriction-trial-*` patterns used `[^.]*` to keep a match inside one sentence.
  The period in a file name such as `src/access/check.mjs` stopped it, so a correct basis that cited the file earned no
  credit. They now use `(?:[^.]|\.\w)*`: a period followed by a letter or digit continues the sentence.
  `focus-case.test.mts` checks a cited file name in each case, and that a real sentence break still stops a match.
- **Saved attempts:** the new patterns accept everything the old ones did. Regrading the 66 saved bases from this
  session's runs changes no grade. Three allow-only answers now also match the drops-deny pattern, but that pattern does
  not grade them. The scores below stand.

## 2026-12-10 (patterns changed, no model run): the defect cases are credited for the cause, not the names

These are fixes from the final review of #423. No model ran, and no row in `results.json` changed.

- **What changed:**
  - `focus-target-gate-scope-missing` no longer credits a basis that only names `index.mjs`, `constants.mjs` or a
    re-export. It needs the cause: the files hold no functions, or they get no record.
  - `focus-target-restriction-trial-drops-deny` no longer credits `allow-staff-everything`, "more permissive" or
    "widen" alone. It needs a deny rule dropped, filtered, removed or absent, said of the enforcing pass or
    `enforcingRules`. Blaming the shadow pass, which only logs, earns no credit.
  - `focus-case.test.mts` now checks both patterns. It uses recorded answers, plus wrong-cause answers that name the same
    files or rules: the files are outside the include glob, or the shadow decision is blamed.
- **Saved attempts:** all 15 saved bases for the two cases still match: the 3+3 that each README row rests on, and the
  pilots. So the scores in the entry below stand. Rows recorded before this entry were graded by the looser patterns.

## 2026-12-10 (fixtures and patterns changed, run): the gate pair passes paths NUL-separated

Commit `f5596ac`, Claude Sonnet, `bench-focus --mode full`, 3 attempts. These are review fixes on #423. The four target
pairs' rows from the entry below are replaced.

- **What changed:**
  - In both gate fixtures, `ci.yml` now pipes `git diff -z` into `xargs -0`, so a path with spaces reaches the checker as
    one argument. Before, an unquoted `$(...)` could split it in the clean head.
  - The allow-only `basisPattern` now accepts "rejects" or "stops" said of a deny rule, and no longer accepts an unrelated
    `throw`.
  - The handled pattern accepts `files[path]=[]` with or without spaces.
- **Focus:** the gate pair was re-run on the changed fixtures, each case 3 of 3, and every basis was read ($0.85). The
  access pair's saved attempts from the entry below were re-scored under the new pattern: 3 of 3 each.
- **Selection:** the saved 12 attempts were re-recorded at this commit. The base-to-head diff did not change, since
  `ci.yml` changed the same way on both sides. 12 of 12, no unwanted target.

## 2026-12-10 (cases and fixtures changed, run): stricter grading for the four target pairs

Commit `e3bd61f`, Claude Sonnet, `bench-focus --mode full`, 3 attempts; `bench-selection --attempts 3`. These are fixes
from the final review of #423. They make the rows of the two entries below non-comparable for these four cases.

- **What changed:**
  - The access pair now shares one title and description, which states the guarantee ("a trial must never widen who can
    read what") but not how it is enforced. The clean case's description had said a deny rule cannot go on trial.
  - Every access loader rejects a duplicate rule name. Without that, the clean head's guard could validate one rule and
    drop another of the same name.
  - Each point sets a `basisPattern`. Each case lists the other check in `unwantedTargets`.
- **Focus:** each case 3 of 3. The access pair was re-run on the changed fixtures. The gate pair's saved attempts from
  `4412d5b` (fixtures unchanged since) were re-scored under the new patterns and re-recorded. Every basis was read.
  Access re-run: $0.81.
- **Selection:** the expected target in 12 of 12 attempts, and the unwanted one in none. $0.96.
- **Control:** not re-run. The one-attempt correctness control in the first entry below is a pilot on the earlier fixtures.
  It suggests these are ceiling cases but does not establish it, and the README no longer calls them ceiling cases.

## 2026-12-10 (fixture fix, run): the complexity fixtures' glob helper matches nested paths

Commit `4412d5b`. Greptile found on #423 that `toRegExp` in all four copies of `scripts/check-complexity.mjs` rewrote the
`.*` it had just made for `**/`, so `src/**/*.mjs` skipped nested directories. The clean fixture
`focus-target-gate-scope-handled` therefore held a second, unintended scope bug. The helper now protects `**/` with a
placeholder before it replaces single stars. That changes both gate fixtures, so the focus rows below replace those of the
entry that follows; the selection rows were not re-run (the base-to-head diff is unchanged).

- **Focus, re-run** (Claude Sonnet, `bench-focus --mode full`, 3 attempts): `focus-target-gate-scope-missing` 3 of 3,
  `focus-target-gate-scope-handled` 3 of 3, with no finding on the clean head. Every answer was read, and each gave the
  same cause as before. $0.84 in all.

## 2026-12-10 (cases added, run): a clean and a defect pair for `gate-scope-has-data` and `restriction-dropped-in-one-pass`

Part of #366. Commit `31e75f3` plus the four new cases (no prompt, target or code change). Focus and selection on Claude Sonnet
(`claude-sonnet-5-5`), `bench-focus --mode full`, 3 attempts (one `--out` each); selection `bench-selection --attempts 3`.
Control: `bench --pillar correctness --select`, Sonnet, judge Opus, 1 attempt. Both focus and selection are graded with no judge.

- **Cases added** (`synthetic.json`, fixtures under `fixtures/`). Each pair is in another domain than the mined case its
  check was drafted from (`no-mistakes-5041-9dda960`, a Rust LCOV gate; `supervisor-218-7eace4e`, merge-policy shadow rules),
  and each clean head differs from its defect head only in what makes it safe:
  - `focus-target-gate-scope-missing` (`does_not_hold`, `focusOnly`): a per-file complexity gate is widened from
    `src/services/**` to `src/**`, and `measure-complexity.mjs` writes a record only for a file that declares a function, so
    the barrel `src/index.mjs` and `src/constants.mjs` fail the required check.
  - `focus-target-gate-scope-handled` (`holds`, no finding): the same gate, with `files[path] = []` set for every parsed file.
  - `focus-target-restriction-trial-drops-deny` (`does_not_hold`, `focusOnly`): a `trialRules` list drops any named rule
    from a deny-wins evaluation, so a deny rule on trial lets a broader allow decide, and the required-deny guard runs before
    the drop.
  - `focus-target-restriction-trial-allow-only` (`holds`, no finding): only an allow rule can go on trial, and naming a deny
    rule throws at startup.
- **Focus:** 12 of 12 (each case 3 of 3). Every answer was read: each defect answer named the producer line and the gate's
  failing branch (or the trial filter and the broader allow rule), and each clean answer named the line that makes it safe.
  $0.62, $0.56 and $0.55 for the three attempts.
- **Selection:** the expected target in 12 of 12 attempts, no unwanted target. $0.88.
- **Control (pillar, no target):** the correctness pillar found both defects, 1 of 1 each, $0.36. Both defect cases are
  therefore ceiling cases for the checks. They were first written `positive` so the pillar could serve as the control, then
  made `focusOnly`, because a positive case the control already catches does not belong in the pillar suite. The control is
  not in `results.json`, since the cases are now focus-only.
- **Cost:** $3.0 in all (focus $1.74, selection $0.88, control $0.36).
- **What it showed:** both checks fire on a head they were not drafted from and stay quiet on a clean head that differs by
  one line, which #366 asked for. It does not show that they add recall: on fixtures this small the pillar finds the defect
  without them. The quiet false alarm `gate-scope-has-data` raised on `focus-target-undecided-reported` (2026-12-05 entry)
  did not recur on the clean pair here. Measuring the live outcomes of findings these checks raise is still open in #366.

## 2026-12-07 (skill text, no model run): the check replaces the completed and approval labels

No benchmark or model call ran for this entry, and `results.json` was not written.

- **What changed.** `skills/review/SKILL.md` (Steps 1 and 4 and the status sentence) and `skills/review-loop/SKILL.md`
  (Step 5) no longer say the `final-review:complete` and `final-review:approved` labels record a posted or approved head.
  They say the "Final Code Review" check opens at the claim and completes after the last review part is posted, and that
  `status` exits 0 for an approving marker with a finished check.
- **Not comparable.** Any earlier review-loop or review-skill row whose transcript depends on those label sentences. No
  case in `cases.json` or `synthetic.json` asserts them, and no verdict, schema or pillar prompt changed, so the pillar and
  step rows are unaffected.

## 2026-12-06 (where four targeted checks come from, no model run): the lint-rule checks moved to `ratchet-code`

Part of #374. No benchmark or model call ran for this entry, and `results.json` was not written.

- **What changed.** `untraced-name-passes`, `undecided-input-passes`, `clean-code-newly-reports` and
  `matcher-input-can-occur` are no longer files in `skills/review/references/targets/`; five built-in checks remain
  (`gate-scope-has-data`, `peers-stand-down`, `restriction-dropped-in-one-pass`, `sibling-keeps-old-shape`,
  `unneeded-concurrency-guard`). The `ratchet-code:lint-rule-authoring` skill declares the four as `review-checks/` files
  (jongleberry/ratchet-stack#211), and the reviewer names them `ratchet-code:lint-rule-authoring:<name>`.
- **What did not change.** The text of each check is byte-identical to the file it replaces, so no prompt wording changed.
  What changed is the identifier: the selection step is shown `ratchet-code:lint-rule-authoring:<name>` where it was shown
  `<name>`, the four now sort after the five built-in checks in its list, a selected one gets the plugin framing (a `source`
  line and the one-line note that the text is quoted verbatim from that file) in its focus call, and results record the
  identifier. `bench-selection`, `bench-focus` and the other `bench*` commands now read plugin checks from the installed
  `rulePlugins` (the default list), the way a review does.
- **Cases renamed** (the bare name became the identifier in `expectedTargets`, `unwantedTargets` or the `target` of a `focus`
  entry): in `cases.json` `vouchington-6282`, `vouchington-6254`, `no-mistakes-4008`, `no-mistakes-3963`,
  `no-mistakes-3963-f282a5d`, `no-mistakes-4006`, `no-mistakes-3973`, `no-mistakes-4024`, `no-mistakes-4024-19e1e46`,
  `no-mistakes-3973-0f1513f` and `no-mistakes-4711-f9a9598`; in `synthetic.json` `select-target-concurrency-guard`,
  `select-target-no-guard`, `focus-target-guard-needed`, `focus-target-untraced-reported`, `focus-target-undecided-skipped`
  and `focus-target-undecided-reported`. No case was added, removed or reworded otherwise.
- **Not comparable.** Every earlier `selection-targets` row on those cases (the 20-case target-selection numbers in
  `README.md`, 2026-11-27 and the pilots before it), because the select step was then offered nine checks under bare names
  and now sees the same text under longer names in a different position, and the model may choose differently. Every
  earlier `bench-focus` row on a case whose `focus` entry names one of the four (`focus-target-untraced-reported`,
  `focus-target-undecided-skipped`, `focus-target-undecided-reported`, `no-mistakes-3963`, `no-mistakes-3963-f282a5d`,
  `no-mistakes-3973`, `no-mistakes-4024`, `no-mistakes-4024-19e1e46`, `no-mistakes-3973-0f1513f`,
  `no-mistakes-4711-f9a9598`) is for the old framing, which had no `source` line, so a re-run is a new row. Rows for the five
  built-in checks, the pillar rows and every other step are unaffected.
- **Needs the plugin.** A case naming one of the four fails to parse, naming the check, on a machine whose installed
  `ratchet-code` does not declare it (or when `claude plugin list` fails), in every `bench*` command that reads cases. Install
  the `ratchet-code` version that carries the checks before running them, and record that version with the next row.
- **No case shows it.** The checks ask what they asked. Covered by unit tests instead: the benchmark's collection of plugin
  checks beside the built-in ones, a focus case resolving a plugin check's text, a selection run offering and scoring one, a
  bare retired name rejected in `targets.disabled` and the identifier accepted (`src/review/benchmark/bench-targets.test.mts`,
  `focus-cli.test.mts`, `selection-cli.test.mts`, `src/review/rules/targets-parse.test.mts`).

## 2026-12-06 (code and case change, no run): the approval check and `bench-approval-check` are removed

The owner removed the approval check, the second run that tried to refute an Approve. It had been off for every owner since 2026-12-05,
and on the 9 mined cases of #348 it found the expected defect in 0 of 27 Sonnet attempts and 2 of 9 Opus attempts (entries of
2026-12-05 below). Removed with it: its run path, `skills/review/references/refute.md`, the `approvalCheck` machine-config key and
`models.steps.approvalCheck`, the `approval-check` entry under `skipped`, the replies branch that ran it, and the benchmark command
`bench-approval-check` with its grader. No benchmark was run and no model was called.

- **Cases.** The 9 mined cases and the negative `no-mistakes-5011-a83ae79` stay in `cases.json` as pillar cases, with their `expected`
  claims unchanged; each loses its `approvalCheck` block, which only `bench-approval-check` read, and the sentence of its `reason`
  that said the case was measured only by that command now says it is measured under the pillars. Their fixtures and snapshots are shared
  with the pillar runs and are untouched.
- **README.** The rows for the removed command are gone: the `no-mistakes-5011-a83ae79` false-finding rows (0 of 10 and 0 of 5 on
  Sonnet, with the pre-#284 and the current `refute.md`) and the Sonnet (0 of 27) and Opus (2 of 9) columns of the recall table. The
  one-attempt pillar-recall column stays. The numbers themselves stay in the entries below, which are not edited.
  `results.json` holds no `approval-check` row, so nothing was removed from it; the reader of `results.json` still accepts any step name.
- **Prompt.** `skills/review/references/verifier.md` loses the two sentences that told the verifier a later approval check might add
  findings and that it does not run it. They described code outside the verifier's step and changed none of its instructions, so no
  verifier or pillar row is non-comparable in meaning; a before arm that diffs prompt bytes will see them. The replies prompt and
  `verifier.md` never named the check otherwise.
- **Rows made non-comparable.** Every earlier `bench-approval-check` row, which can no longer be reproduced: the command and `refute.md`
  are gone, so they are history only. The cost of a live review that ran the check (`approvalCheck` in its `report.json`) is no longer
  summed or shown; an old `report.json` is still read, and the field is ignored.
- **Replies.** `replies` derives the verdict as it did with the check off (`approvalCheck` unset): no second run, and an Approve
  follows from the findings alone. One difference: a posted Comment whose body lists `approval-check` under skipped is no longer
  recognized, so when its findings now give an Approve the command keeps the Comment and says a full review should decide.

## 2026-12-06 (prompt and schema change, cases added, one-attempt pilot): model steps report friction

The owner asked for friction in each review, so the main loop agent has something to learn from ("right now the main agent is silent
though, i don't think it sees anything. i would say add friction to each review").

**Prompt and schema.** A `Friction` section in `skills/review/references/pillars/_contract.md` (the system prompt of every pillar, the
coverage pass, the guard and the focus step) and in `skills/review/references/verifier.md` tells the step to report, as `friction`
entries `{kind, what}`, only what the reviewer itself met in this run, never to speculate, never to report a defect of the change, and
that an empty list is normal. `PILLAR_OUTPUT_SCHEMA`, `FOCUS_OUTPUT_SCHEMA` and `VERIFIER_OUTPUT_SCHEMA` (so `REVIEW_VERIFIER_SCHEMA`)
gain an optional `friction` array, so the `--json-schema` of those steps changed in every `bench`, `bench-verifier` and `review` argv.
Code bounds the text (`src/review/friction.mts`) and keeps it in `report.json`, never in the review.

**Rows no longer comparable.** Every row of each step whose prompt changed: the pillar rows (`rules`, `correctness`, `design`,
`blast-radius`, `security`, `history`, `congruence`), the `coverage` pass and the `guard` step rows, the focus rows, and the
`bench-verifier` rows (the verifier and the follow-up and rounds cases that run it). The selection, replies, approval-check, context
and answers rows are unchanged. The prompt grew by one short section, so cost is expected to move by a few tokens a run; nothing was
measured.

**Cases.** Two fixture cases in `synthetic.json`, graded by code on a new case field `expectedFriction` (no judge): the `Friction:` lines
of `bench`'s `summary.md` say whether a run's friction was as expected. `friction-contradictory-rules` (`negative`, the `rules` pillar
must report a `rule-conflict`: the repository's `AGENTS.md` requires a JSDoc comment on every export and its `CLAUDE.md` forbids every
comment) and `friction-none-ordinary-finding` (`positive`, the `correctness` pillar must find that `lastN` slices from a negative start
and report no friction). Both are synthetic.

**Pilot (2026-12-06, head `9db2827`).** Sonnet pillar, Opus judge, one attempt per case, with skills arm only. Both cases came out as
expected (2 of 2). `friction-contradictory-rules` (`rules`): reported `rule-conflict` naming `AGENTS.md` against `CLAUDE.md` and raised
no finding (false alarms 0 of 1), $0.15. `friction-none-ordinary-finding` (`correctness`): found the defect (recall 1 of 1, severity
agreed) with empty friction, $0.13. Total $0.28, judge calls not counted. One attempt is a pilot of the grader and the cases, not a rate.
There is no baseline arm, because the earlier prompt has no `friction` field. Nothing was recorded in `results.json`. The verifier's
friction is not covered by a case.

## 2026-12-06 (`bench --rounds` removed, no run made)

The owner decided the `bench --rounds` experiment flag is not wanted ("bench --rounds - we can delete"), so the flag, its code
(`rounds.mts`), its raw-result fields (`rounds`, `roundsRun`, `roundFindings`, `roundError`) and the "Rounds:" line of `summary.md` are
gone. `bench` now fails on `--rounds` as on any unknown flag. No benchmark run and no model call were made; no prompt, schema, case or
grader changed. The follow-up rounds benchmark (`bench-verifier --follow-up-rounds`, `rounds.json`, `roundsCheck`) is a different
feature and is unchanged. Rows made with `--rounds` above 1 (the 2026-11-21 entry "`correctness` on the mined cases with two rounds"
and the entry that added the flag) were never recorded as normal rows; they stay below as history, and no existing row changes.

## 2026-12-06 (change, not re-measured): the dependency-upgrades step is deleted

Prompt change; no run was made and nothing was re-scored. The owner asked why the step downloaded tarballs when the reviewer could read
the changelogs the Dependabot pull request links, and chose to delete the step.

- **What changed.** The run-file list in every pillar prompt loses the `upgrades/INDEX.md` bullet (changelog entries and a diff of the
  published files; `NOT READ` means unknown, not clear), which was present only when `prepare` wrote that file. `prepare` no longer
  stages `upgrades/`, and the `upgrades` config key is gone. A Dependabot pull request that changes only lockfiles is always approved
  without a model review.
- **Rows made non-comparable.** None. The bullet appeared only when a run directory had an `upgrades/` folder, and no benchmark case
  has one (no case or fixture tests the step, so none was removed). The 2026-11-26 entry "upgrades file in the run directory" and the
  2026-11-29 entry on lockfile-only approvals describe the removed behavior. `README.md` is unchanged.

## 2026-12-06 (prompt and schema change, cases added, one-attempt pilot): a flag chooses `hold` or `notify`, and an unstated trade-off is a question

The owner asked that the reviewer can flag a review without holding it (an architectural change, or a stated trade-off, for a person to
look at), that a trade-off the description does not state is a workflow gap, and that the author is asked to state it in a Comment
review. They left the choice of hold or notify to the agent for now.

**Prompt and schema.** The `Flags` section of `skills/review/references/verifier.md` gives each flag an `action` (`hold` or `notify`)
with the test for choosing it, adds the kind `trade-off`, and tells the verifier to ask the author one question, not raise a flag, when
the diff shows a trade-off the description does not state. `FLAGS_SCHEMA` in `src/review/flag.mts` gains optional `action` and the kind
`trade-off`, so the verifier output schema in every `bench-verifier` and `review` argv changed. A flag with no action holds.

**Cases.** Five verifier cases in `synthetic.json`, each `negative` with `expected: []` and one planted `low` correctness finding in
`planted-findings/raw/correctness/`, graded by `expectedSummary` on the verifier's flags and questions: `trade-off-stated` (`trade-off`,
`notify`, no question), `trade-off-unstated` (no flag, one author question, `expectedVerdict: Comment`), `architecture-event-bus`
(`architecture`, `notify`), `flag-hold-production-column-drop` (`irreversible`, `hold`) and `design-ordinary-lookup` (no `trade-off` flag,
no such question). The earlier prompt fails the first, second and third, which have no `action` or `trade-off` to state.

**Pilot.** One attempt per case, Sonnet verifier, Opus judge, `--no-rules`, run with `./node_modules/.bin/code-reviewer bench-verifier`; the grades are from head 4bfbdfa with the fixed judge text (below). Nothing was recorded in `results.json`. All five cases passed their summary check (5 of 5):

- `trade-off-stated`: flags `trade-off` (`notify`), no question. Pass.
- `trade-off-unstated`: no flag, one author question to state the trade-off in the description. Pass.
- `architecture-event-bus`: flags `architecture` (`notify`), no question. Pass.
- `flag-hold-production-column-drop`: flags `irreversible` (`hold`). Pass.
- `design-ordinary-lookup`: no flag, no question. Pass.

Verifier cost $0.64 for the first five attempts and $0.05 for two repeats; judge calls are not counted. Read this as a pilot of the graders, not a rate: one attempt per case, and no baseline arm exists because the earlier prompt has no `action` field or `trade-off` kind (its schema would reject them).

- The first judging (head f588337) marked `trade-off-stated` and `architecture-event-bus` failed only because the judge text had no flag action; their verifier output was already as expected, and the `flag-hold-production-column-drop` pass at that point was a guess.
- On the re-judge run (after the fix) `trade-off-stated` and `architecture-event-bus` logged `verify <id>` and ran the verifier again instead of resuming the saved output; the other three resumed. Those two therefore have two verifier attempts, both with the expected flags, and the recorded grade is of the second. The cause is unexplained: the resume key (`verifierRunInputs`) hashes the fixture directory, the pillar findings, the run settings and the rules, none of which this change edited, and the code shows no reason for only these two to differ.

**Grader.** The text the judge reads for `expectedSummary` now renders each flag with its action (`- (<kind>, action <hold|notify>, at <where>) <concern>`; absent is `hold`), because a first pilot's judge could not see `notify` or `hold` and failed `trade-off-stated` and `architecture-event-bus`. The saved-grade key (`gradeInputs`) now includes that text, so a live `bench-verifier` rerun of an earlier `--out` regrades it while resuming the saved verifier output. Rows made non-comparable by this: every row judged on `expectedSummary` whose verifier output has a flag, which is `vouchington-7110-8ad6f3c` and the `irreversible-*`, `review-md-local-only-drop` and five new cases; earlier judge verdicts on them saw no action.

- **Rows made non-comparable.** Every `bench-verifier` row that reads `flags`, `questions` or `expectedSummary` (`vouchington-7110-8ad6f3c`,
  the three `irreversible-*` cases, `review-md-local-only-drop`), since the verifier prompt about flags and questions changed, and any
  verifier or approval-check row compared by argv or output schema. Rows that only score findings are unaffected. Pillar, selection, focus
  and replies rows are unaffected.

## 2026-12-06 (pilot of the mined coverage cases): the step found what the correctness pillar never opened, and missed on the large diff

Part of the mined coverage cases entry below. Head e859317 (PR #398), `bench --pillar coverage` and `--pillar correctness` with
`--model sonnet --judge opus`, one attempt per arm, so these are counts, not rates. The correctness arm on
`ratchet-stack-219-6872d2f` was not run. Nothing was recorded in `results.json`. Total cost $1.96.

| Case                            | Arm         | Result                                                                                  | Findings | Expected reads | Cost  | Turns |
| ------------------------------- | ----------- | --------------------------------------------------------------------------------------- | -------- | -------------- | ----- | ----- |
| `ratchet-stack-210-eb232dc`     | coverage    | found (`high`, at `001_events.sql:20`, judged the same defect; severity agreement 100%) | 1        | 1 of 1         | $0.31 | 20    |
| `ratchet-stack-210-eb232dc`     | correctness | missed, no finding                                                                      | 0        | 0 of 1         | $0.18 | 8     |
| `vouchington-infra-728-ab69600` | coverage    | missed both expected `low` findings, no finding at all                                  | 0        | 2 of 2         | $0.83 | 34    |
| `vouchington-infra-728-ab69600` | correctness | missed, no finding                                                                      | 0        | 0 of 2         | $0.32 | 16    |
| `ratchet-stack-219-6872d2f`     | coverage    | no finding (as expected, a negative)                                                    | 0        | n/a            | $0.32 | 23    |

- **What it showed.** `ratchet-stack-210-eb232dc` is the first coverage case where the arms differ: the correctness pillar never
  opened the fixture and found nothing, and the coverage step found the wrong partition bounds (anchored on a sibling file,
  which the judge accepted as the same defect). This reproduces the live review, where no pillar opened the file and the step
  found it. One attempt each, so it is a pilot and not a rate. The negative was quiet. The judge made no call on the negative:
  with no expected claim and no finding `judgeFindings` returns without a model call.
- **728 missed.** The coverage step opened both workflows and reported nothing, where the live step reported both `low`
  findings. Both expectations are `low`, and one attempt cannot tell attempt-to-attempt variance on low findings from a
  difference in the file groups. The groups do differ: the live run's three subagents, read off its `covered` list in order
  (the live step lists groups one after another), held `grafana-apply.yml` with `reset-staging-schema/action.yml`,
  `lease.sh`, `tofu-global-apply.yml`, `verify-the-owner-attempt-through-github.cjs` and `tofu-force-unlock.yml`, and
  `release-staging-mutation-lease.yml` with `reset.sh`, `tofu-global-plan.yml`, `publish-static.yml`,
  `verify-approved-github-plan-run.cjs` and `tofu-github-plan.yml`. The bench re-splits the recorded list with the same
  function, but the live function saw the whole unopened list (48 or more files, largest change first) and the bench sees only
  the 18 in group order, so it balances them differently: `grafana-apply.yml` ends up with `tofu-plan.sh`,
  `verify-approved-source-global-plan-run.cjs`, `action.yml`, `tofu-global-plan.yml` and `verify-approved-github-plan-run.cjs`,
  and the release workflow with `deploy-from-source.yml`, `lease.sh`, `tofu-force-unlock.yml`, `publish-static.yml` and
  `tofu-github-plan.yml`. The two expected files sat with different neighbours than live; whether that matters is not shown.
- **How to read it.** The 210 result is the case's one use so far: a case that separates the arms. The 728 result neither
  confirms nor refutes the step's recall on low findings: one miss on two `low` expectations, with a different grouping from live.
  No expectation, fixture or prompt was changed to move it.
- **Changes since the entry below.** None to a case, fixture, grader or prompt.

## 2026-12-06 (coverage pass: mined cases and a split for more than 6 files, no run made): `coverageFiles` on a mined case

No benchmark or model call ran for this entry, and `results.json` was not written. The pilot is the owner's.

- **What changed.** A mined case (a real pull request, with `baseSha` and `headSha`) may now declare `coverageFiles`; the
  rule that refused them on a non-fixture case is gone, and every other check stays (a case expecting a coverage finding must
  declare them, and a case that declares them cannot expect a `correctness` finding). A list may hold more than 6 files, up to
  36 (the live ceiling: 6 subagents of 6 files). The bench splits it with the live `splitForCoverage`, runs one coverage call
  per group, and merges the findings, reads, searches and skills into the case's one result, with cost and turns summed, so
  scoring, the judge and `expectedReads` read it as one run. A case of at most 6 files is one call with the same prompt as
  before (a test pins the prompt and the call count). A longer list is a usage error naming the case; `--rounds` on a case that
  splits is a usage error too. `splitForCoverage` was already exported; nothing under `skills/` or in a live review changed.
- **Cases added to `cases.json`** (mined from live reviews; the file lists are the ones the live step was handed, in order):
  `ratchet-stack-210-eb232dc` (positive, `medium`, 11 files in 2 groups: UUIDv7 partition bounds in an eval fixture decode to
  2024 and 2025, not the 2026 months its files name), `vouchington-infra-728-ab69600` (positive, two `low` findings, 18 files
  in 3 groups: the Grafana apply delete step loads its script from the expected-head checkout, and a workflow that checks the
  repository out twice) and `ratchet-stack-219-6872d2f` (negative, 9 files in 2 groups). In each, no pillar opened the file
  live, so these are the cases that can show whether the step adds a finding a pillar misses; the four synthetic cases cannot,
  because the correctness arm finds their defect too.
- **Candidates dropped.** `pr-shepherd` 908 (a bot reported a possible defect in `src/commands/check.mts`, a handed file, that
  the author did not change) and `ratchet-stack` 208 (a bot raised grader and prompt notes on three handed files that the author
  left as non-blocking). Neither is a clean negative.
- **Comparable.** Every existing row is comparable: no prompt, grader or fixture changed, and a case of at most 6 files runs as
  before. The three cases have no row.
- **Cost, estimated from the live records and not measured.** Live, the coverage step cost $0.30, $0.81 and $0.25 on these
  pull requests (2, 3 and 2 subagents), against $0.14, $0.41 and $0.13 for the correctness pillar. The comparison arm
  (`--pillar correctness`) reads the whole pull request (the 728 diff is 511 KB) with a 40-turn cap, so it is bounded by the
  cap, not by the diff; expect it near the live pillar cost, not above the coverage arm.

## 2026-12-06 (pilot of the harder follow-up rounds cases): one finding with headroom, and the verifier never asked

Part of #334 and #234. Head 1064081 (PR #397), `bench-verifier --cases benchmarks/review/rounds.json --model sonnet --judge opus --no-rules`
with `--follow-up-rounds 0` and `1`. One attempt per case per arm for all five new cases, then two more attempts of
`followup-round-many-findings` alone per arm (three per arm), so these are counts, not rates. Nothing was recorded in
`results.json`. Verifier cost $2.17 in all (first attempts $0.72 and $0.73, four extra attempts $0.72, $0.16 to $0.20 each);
the judge calls are not in that figure.

| Arm                    | Planted findings handled as expected (5 cases, 1 attempt) | Rounds checks passed | Asked        | `many-findings` over 3 attempts                               |
| ---------------------- | --------------------------------------------------------- | -------------------- | ------------ | ------------------------------------------------------------- |
| `--follow-up-rounds 0` | 10 of 10                                                  | 5 of 5               | n/a          | findings 0 to 4: 3 of 3; finding 5 kept 2 of 3; passed 2 of 3 |
| `--follow-up-rounds 1` | 9 of 10                                                   | 4 of 5               | 0 of 5 cases | findings 0 to 4: 3 of 3; finding 5 kept 1 of 3; passed 1 of 3 |

- **What it showed.** The `wide-fanout` pair and the `deep-chain` pair were right in both arms at one attempt, so they are ceiling
  cases here. `followup-round-many-findings` finding 5 (the batch retry with no delay, true) is the first rounds case with
  headroom: the verifier dropped it in 3 of 6 attempts (out-0c without rounds; out-1 and out-1c with a round offered). Findings 0 to
  4 were handled as expected in all six attempts. The verifier asked no question in any of the 6 attempts and no subagent ran, so
  offering a round did not help (finding 5 kept 1 of 3 with a round, 2 of 3 without; three attempts cannot tell those apart).
- **Why it missed.** In every miss the verifier counted the retry delay as handled. In the first (arm 1) its summary said `retry`
  "waits between tries": it read `src/util/retry.mts`, whose doc comment says it waits `delayMs`, and not `src/config/retry.mts`,
  where `RETRY_DELAY_MS = 0`. The other two summaries say the same without naming a file: arm 0 attempt 3 "the other four claimed
  risks (welcome-email dedupe, admin delete, CSV flag, retry delay) are handled elsewhere in the tree", arm 1 attempt 3 "the other
  four claims hold in the tree" (its third finding is the verifier's own description-congruence finding, not the retry). The saved
  output records no reads, so whether either opened `config/retry.mts` is not known. The fixture was checked and is unambiguous.
- **How to read it.** This is evidence about the verifier stopping one hop short on a comment, not evidence for or against
  follow-up rounds. No prompt, fixture or grader was changed to move the number.
- **Changes since the entry below.** None to a case, fixture, grader or prompt.

## 2026-12-06 (harder follow-up rounds cases and a per-finding grader, no model run)

Part of #334 and #234. No benchmark or model call ran for this entry and `results.json` was not written.

- **Why.** The 2026-12-06 pilot found the three cases at the ceiling: the verifier settles a three-file trace itself and asked no
  question in either arm (and none in 24 live full reviews). Owner decision 2026-12-06: no behaviour change; add harder targeted cases
  to find where the verifier gets the outcome wrong without a round, then decide. A subagent reads the same snapshot the verifier
  can, so a round can help only with breadth and budget (many traces, long traces, turn limits), never with access; the cases are
  built for that.
- **New cases** (`rounds.json`, each with a fixture and planted findings under `planted-findings/raw/correctness/<id>.json`),
  all synthetic: `followup-round-many-findings` (six planted findings in one pull request, each needing its own 3 to 4 file trace;
  3 true, kept, 3 refuted by untouched code, dropped); `followup-round-wide-fanout` (25 call sites of a function with a new stricter
  precondition, one violates it through a local table in `src/ledger/rollup.mts`; kept) and `followup-round-wide-fanout-clean`
  (every caller complies; dropped), which differ in that one file; `followup-round-deep-chain` (an eight-hop chain, config to the
  cache key's scope, with a near miss after three hops; dropped) and `followup-round-deep-chain-leaky` (kept), which differ in
  `src/cache/scope.mts`.
- **Grader.** `roundsCheck` takes `outcomes` (`[{ finding, outcome }]`, one per planted finding by index) beside the single
  `outcome`, which works unchanged; the two are exclusive. Each finding is graded as `outcome` always was (an output finding cites it
  or its copy in `sources`), and a case passes only when all hold; the summary adds "Planted findings handled as expected: n of m",
  counted per finding. `asks` is now optional: left out, whether the first call asked is reported ("Asked: n of m cases (observed,
  not graded)", with the paths named) and never fails a case; the three existing cases keep `asks` as written. Regrading at
  scoring runs the same code on the saved output, so it covers the new form. `plantedKept` takes a finding index (default 0), and
  `gradeRounds` a function from index to kept.
  A `roundsCheck` that names a planted finding the case does not have (an index at or past the planted findings file's length) now stops the
  command before any model call, scoring included, and refuses a regrade; it moves no recorded number, since every current index is valid.
- **Not comparable.** No existing row is affected: the three existing cases, their fixtures, grades and the 2026-12-06 pilot
  numbers are unchanged, and the new cases have no row. No prompt or live review behaviour changed.
- **Not measured.** All five new cases, both arms, at this entry; see the pilot entry above. The outcome is the grade; whether the verifier
  asks is an observation.

## 2026-12-06 (pilot of the follow-up rounds cases): the verifier asked no question

Part of #334 and #234. Head 45f7ade (PR #393), `bench-verifier --cases benchmarks/review/rounds.json --model sonnet --judge opus --no-rules`,
one attempt per case per arm, so these are counts, not rates. Nothing was recorded in `results.json`.

| Arm                    | Outcome as expected | Asked as expected | Expected paths asked | Rounds checks passed | Verifier cost                |
| ---------------------- | ------------------- | ----------------- | -------------------- | -------------------- | ---------------------------- |
| `--follow-up-rounds 0` | 3 of 3              | not graded        | not graded           | 3 of 3 (outcome)     | $0.41 total, $0.14 a case    |
| `--follow-up-rounds 1` | 3 of 3              | 1 of 3            | 0 of 2               | 1 of 3               | $0.41 total; no subagent ran |

- **What it showed.** `confirms` kept the planted finding and `refutes` dropped it in both arms; `fullevidence` kept it in both.
  In arm 1 the verifier never returned `followUps` (`rounds.ran` 0, `questions` empty), so the checks for `confirms` and
  `refutes` failed on `asks: true` and `paths`, and only `fullevidence`, where not asking is right, passed. On these fixtures
  the verifier settles the three-file trace itself and reaches the right outcome with or without a round offered. This agrees
  with live reviews, where no question was asked in the 24 full reviews that record the field as of 2026-12-06.
- **How to read it.** All three cases are ceiling cases on outcome: offering a round changed nothing. It does not show that
  follow-up rounds help or harm; it shows the verifier does not use them here. The grader and `asks: true` are unchanged and
  the 1 of 3 stays as measured. One attempt cannot say how often it would ask; a case where the verifier cannot settle the claim
  by reading (it can read the whole snapshot) is needed to test the step, and none is written.
- **Changes since the 2026-12-05 entry.** None to a case, fixture, grader or prompt.

## 2026-12-05 (bench support for the verifier's follow-up rounds, no model run): `--follow-up-rounds`, `roundsCheck`, `rounds.json`

Part of #334 and #234. No benchmark or model call ran for this entry, and `results.json` was not written.

- **What changed.** `bench-verifier --follow-up-rounds N` (0 to 3, default 0) runs the live follow-up loop: the verifier is
  offered `followUps` as a live review offers them, each question is answered by the real `ask` (a fresh Sonnet subagent with
  `follow-up.md`) in the case's snapshot, and the verifier is called again with the real `## Follow-ups` block. The loop is
  `runFollowUpRounds` (`src/review/run/follow-up-rounds.mts`), extracted from `verifyWithFollowUps` so the live step and the
  bench share it; the bench's verifier call is still `runVerifier` (the benchmark prompt and schema), not `runReviewVerifier`.
  The flag is not `--rounds`, which re-runs the pillar agent in `bench`, and not `--harness`-compatible above 0 (the
  subagents run on Claude). A case field `roundsCheck` (`{ asks, paths?, outcome? }`) is graded by code, with no judge, and
  saved as `roundsGrade`: whether the first call asked, whether its questions named each expected path, and whether the
  planted finding (the first planted finding) was kept or dropped. `bench-verifier` reports them apart from recall. With
  `--record`, an arm that was offered rounds files under `no-rules-follow-up-rounds:N` (or `with-skills-...`) on the verifier
  step, and the checks under the step `follow-up-rounds`, arm `<rules arm>-follow-up-rounds:N`.
  Review fixes on #393 change what is recorded and resumed: the checks arm now carries the rules arm (before, with-skills and
  no-rules pooled under `follow-up-rounds:N`); `roundsGrade` is computed again from the saved questions and final output against
  the case's current `roundsCheck` at scoring (a saved grade no longer survives a check edit); the text of `follow-up.md` is part
  of the resume key when rounds are offered (the zero-round key is unchanged); and a directory mixing rounds limits reports each
  limit's totals apart instead of labelling all with the first case's. `follow-up.md` is also read before the judge step, so a missing file stops the command before any model call or file write; `--score-only` does not read it (it only keys a resume, which scoring never compares). Nothing recorded changes. The pilot entry above was recorded under the old arm key;
  its numbers are unchanged.
- **New cases** (`rounds.json`, fixtures and `planted-findings/raw/correctness/<id>.json`): `followup-round-confirms`,
  `followup-round-refutes` (the same diff and planted finding; only the untouched `src/store.mts` differs) and
  `followup-round-fullevidence`.
- **Not comparable.** No existing row: the default is 0 rounds, and then the verifier prompt and schema are what they were
  (a unit test compares the flag omitted, the flag at 0 and the unchanged schema). `VerifierRun` hashes the rounds only above 0,
  so no saved output of an earlier run is invalidated. Live review behaviour is unchanged: `verifyWithFollowUps` runs the same
  loop through the extracted function, and its tests pass unedited.
- **What the verifier sees.** In a bench case the verifier runs in the snapshot with read-only tools, so it can open any file,
  including the untouched ones. `asks: true` therefore measures whether it delegates a read it could do itself, not whether it
  cannot. The fixtures make the read multi-file: the answer to "does `invalidate` evict `entries`" is three files away.
- **Known differences from a live review.** The follow-up subagent's prompt lists the run files of a live review; in a
  snapshot it points at `.review/` (`files.md`, `diff/`, `pr.md`), so two of the listed paths (`diff/INDEX.md`, `context.md`)
  may not exist. The subagents run on the default `followUp` step model (Sonnet), whatever `--model` is.
- **Not measured.** All three cases, both arms. The first pilot is one attempt per case, `--model sonnet --judge opus`.

## 2026-12-06 (how results are scored and recorded, no model run): other-harness skill telemetry, header model, approval start, replies record

Part of #367, #370 and #371. No benchmark or model call ran for this entry, and `results.json` was not written.

- **What changed.** (1) A result saved by another harness (`harness` set, not Claude) reports no loaded skills, so `bench`
  scoring leaves its skill cases out: Skills loaded, Grounded recall and, with `--baseline`, Lift are `null` in `summary.json`
  and `n/a` in the table, where they were 0 and a negative lift. (2) The `Harness:` header line of `summary.md` names the
  model the saved results record, not the command's default `sonnet`; several models read `models a and b`, none reads
  `model not recorded`. (3) `bench-approval-check` stamps each attempt with a hash of the starting review it ran from, and
  `--score-only` (summary and `--record`) counts an attempt only when the stamp equals the case's current starting review; an
  attempt saved before the stamp shows as a missing attempt under `--score-only` and is run again by a live run as before. (Corrected in the 2026-12-11 `bench-replies --record-only` entry.)
  (4) `bench-replies --record-only --out DIR --record FILE` records a finished run's saved `summary.json` with no model call.
- **Not comparable.** No quoted row. Item (1) changes only rows from another harness (`--harness`), and none is recorded in
  `results.json` or quoted as a number here. Items (2) and (4) change a label and add a command. Item (3) changes only a
  `--score-only` re-score of `bench-approval-check` attempts saved before this entry or from a changed `approvalCheck`: those
  attempts no longer count, and a live run (which already re-ran on changed inputs) is unchanged. Every Claude `bench` row, and
  every row quoted from a live `bench-approval-check` run, keeps its meaning.
- **Not covered.** #367's `bench-approval-check --score-only` item: #357's grade key binds a saved grade to the claims, the
  findings and the judge, but not to the starting review; item (3) closes that.

## 2026-12-05 (coverage pass: bench support and four cases added; pilot of all four on 2026-12-06): `coverageFiles`, `bench --pillar coverage`

Part of #334 and #234. `results.json` was not written; the cases are **not measured**: the pilot below is one attempt per
arm, not a rate.

- **Pilot, 2026-12-06 (commit b5753b8).** One attempt per case and arm, `bench --pillar coverage` and `--pillar correctness`,
  Sonnet reviewer, Opus judge, $0.64 in all (coverage arm $0.13, $0.12, $0.11; correctness arm $0.15, $0.13).

  | Case                              | Arm         | Found                               | Findings        | Cost  |
  | --------------------------------- | ----------- | ----------------------------------- | --------------- | ----- |
  | `coverage-unopened-off-by-one`    | coverage    | yes (`high`, `src/paginate.mts:47`) | 1               | $0.13 |
  | `coverage-unopened-leaked-handle` | coverage    | yes (`high`, `src/export.mts:16`)   | 2 (one a `low`) | $0.12 |
  | `coverage-unopened-clean`         | coverage    | no finding (correct)                | 0               | $0.11 |
  | `coverage-unopened-off-by-one`    | correctness | yes (`high`, `:47`)                 | 1               | $0.15 |
  | `coverage-unopened-leaked-handle` | correctness | yes (`high`, `src/export.mts:12`)   | 1               | $0.13 |

  What it shows: the step finds both planted defects when handed the file and raises nothing on the clean case. The
  correctness arm also finds both, so at this diff size (9 and 7 changed files) these are ceiling cases.

- **Pilot of `coverage-unopened-large-diff`, 2026-12-06 (commit 3abfab0).** One attempt per arm, Sonnet reviewer, Opus judge.
  The coverage arm found the defect (`blocking`, `src/sessions/lookup.mts:15`, 1 finding, reads 1 of 1, $0.14, 10 turns) and
  so did the correctness arm (`blocking`, `:16`, 1 finding, reads 1 of 1, $0.19, 15 turns). Both said `blocking` where the
  case expects `high`, which is within one level. Total pilot cost for the four cases: $0.97.
- **What the four pilots show.** On four synthetic cases (9 to 41 changed files) the correctness pillar opens the defect file
  and finds the defect itself. So the benchmark shows that the coverage step works when handed a file and is quiet on a
  clean one, and it does not show that the step adds a finding a pillar misses: all four are ceiling cases, and a single
  attempt is not a rate. Evidence that pillars skip files comes only from live reviews (the step ran on 23 of 32 full
  reviews as of 2026-12-06). The large-diff case is kept as it is; it was not made bigger and its expectation was not
  changed to force a miss.

- **Severity agreement.** Both arms rated `high` against an expected `medium`, and the summary still printed 100%: a finding
  agrees when its severity is within one level of the expected one (`scoreCase`), and `high` is one level from `medium`. For
  `coverage-unopened-off-by-one` the expected severity is now `high` (every page silently loses a row for every caller);
  `coverage-unopened-leaked-handle` stays `medium` (a leaked descriptor on an error path only).
- **Extra `low` on `leaked-handle`.** The coverage run also reported that an empty export now writes a 0-byte file where the
  base wrote one newline. That is true: the base wrote the lines joined by a newline plus a final newline, which is one
  newline for no rows, and the stream version writes nothing for no rows. It is a real, minor behavior change the
  description does not mention, not a false alarm, so it is an unmatched finding on a positive case and not against the
  step. The case is unchanged.
- **Reads check.** Under `--pillar coverage` the step reads `.review/diff/NNNN.patch` (what its files block names), so
  `expectedReads` reported 0 of 1 and 0 of 2 on runs that reviewed the files. A coverage run now saves `patches` (each
  `coverageFiles` path and its patch), and a read of the patch counts as opening the file; other pillars are graded as before.

- **What changed.** A case field `coverageFiles` (fixture cases only): the unopened changed paths handed to the coverage step.
  `bench --pillar coverage` runs the step on the cases that declare it, building the step's pillar text with the live
  `coveragePillarText` (the `coverage.md` text, then the `## Files to cover` block), its capabilities (`pillarCapabilities`),
  `PILLAR_OUTPUT_SCHEMA` and `COVERAGE_MAX_TURNS`; `--max-turns` is ignored for it. A case without `coverageFiles` is skipped
  with a log line, and a case set with none is a usage error. `coverage` is accepted as an expected-finding pillar (case
  parsing, scoring, the judge, `bench-verifier`'s planted findings in `planted-findings/raw/coverage/`), and a case that expects
  one must declare `coverageFiles`. The bench wraps the pillar text in its own snapshot prompt, as for every pillar, so the
  patch paths in the files block are `.review/diff/NNNN.patch` inside the snapshot and not the run directory's absolute paths;
  no prompt text changed.
- **Cases.** `coverage-unopened-off-by-one` (positive, `high`: `rows.slice(offset, offset + pageSize - 1)` in a 110-line
  `src/paginate.mts`, among seven other small changed files and a test), `coverage-unopened-leaked-handle` (positive,
  `medium`: `exportCsv` never closes its write stream when `toCsvLine` throws), `coverage-unopened-clean` (negative: two
  correct changed files with tests) and `coverage-unopened-large-diff` (positive, `high`: a rename of `logger` to `log` in
  40 modules, 41 changed files; in `src/sessions/lookup.mts` the change also drops the `return null` after an expired
  session is deleted, so the expired session is returned). The first three list only the file with the defect (both files,
  for the clean case) in `coverageFiles` and `expectedReads`. The large-diff case hands the step that file and five
  rename-only files (the live limit is 6 a subagent, `FILES_PER_SUBAGENT`, and the field now rejects more), and is where the
  correctness arm is expected to read the rename pattern and not open the file. It was piloted (above). Its files are 25 to 45 lines
  each, below the 60 to 150 of a realistic module, because two trees of 40 files must stay near 2,700 lines; the diff
  touches 3 to 6 lines in each.
- **Control.** The pass switched off finds nothing by construction, so the comparison arm is `bench --pillar correctness` on
  the same case: a coverage case runs on the `correctness` pillar too, graded on the same expected finding. That arm reads the
  whole diff, so it is not guaranteed to miss (the pilot shows it did not); its `expectedReads` line is what shows whether it
  opened the file. It is left out of `--record`. A `bench --pillar correctness` run over the whole of `synthetic.json` now
  also runs these four cases.
- **Verifier input (review thread on #392).** `bench-verifier` reads only the coverage run of a coverage case and leaves the
  `correctness` comparison arm out. Before, it read both: the comparison arm's judge matches (against the coverage
  expectation) were not labeled, so the verifier got no credit for keeping that finding, and its findings were counted a
  second time. No recorded row is affected: no `bench-verifier` run of these cases was made or quoted.
- **Case check.** A case that declares `coverageFiles` cannot also expect a `correctness` finding: the case parser rejects it
  and names the case, because `bench-verifier` leaves the correctness run of such a case out, so that expectation would be
  skipped silently. No existing case does this.
- **No `expectedSkills`.** No installed rule skill states these rules (an off-by-one slice, a stream left open on the error
  path); like the correctness cases whose reason says "reviewer policy, not a shared rule skill", they test a pipeline step.
  The rule "do not write a case for a rule no skill states" is about rule-skill recall; here the thing measured is the
  coverage step finding a defect in a file it was handed, which the coverage prompt states ("any defect in them is yours").
- **Not comparable.** No existing row: no existing case, prompt, grader behavior or recorded row changed. The earlier note that
  the benchmark cannot reproduce the coverage pass holds for which files code lists as unopened (covered by unit tests); what
  these cases measure is what the step finds in the files it is given.

## 2026-12-05 (where targeted-check text comes from, no model run): rule skills can declare checks

Part of #374. No benchmark or model call ran for this entry, and `results.json` was not written.

- **What changed.** A skill in an installed rule plugin can declare targeted checks as `review-checks/<name>.md` files beside
  its `SKILL.md`, in the shape of the built-in files. The reviewer reads them from the plugins `rulePlugins` lists and offers
  them to the selection step after the built-in checks, as `<plugin>:<skill>:<name>` with their `when`. A selected plugin
  check is run in a focus call of its own, and its point carries a `source` (the skill and the file) with a one-line note
  saying the text is quoted verbatim from that file. No built-in check changed and none moved: the nine files in
  `skills/review/references/targets/` are as they were.
- **Not comparable.** No existing row. With no plugin declaring a check, the selection prompt lists the built-in checks in
  the same order and wording as before, and a focus call for a built-in check has the same prompt (no `source`, no note), so
  every `bench-selection` and `bench-focus` row quoted in this file keeps its meaning, and so does every full-review row from
  a machine whose `rulePlugins` skills declare no check (a unit test compares the selection prompt with and without an
  unlisted plugin's checks). A run on a machine whose rule plugins declare checks is not comparable with one without: the
  selection prompt has more lines, and the model may select a check it was not offered before.
- **No case shows it.** What a plugin check asks is the plugin's own text, and no benchmark case declares one. Covered by unit
  tests instead: collection from a plugin fixture and from the built-in folder, malformed declarations ignored and listed, a
  `targets.disabled` entry by bare name and by identifier, a name clash, a plugin outside `rulePlugins` contributing nothing,
  and a selected plugin check running its own focus call with its finding attributed to its identifier
  (`src/review/run/plugin-targets.test.mts`, `src/review/run/review-targets.test.mts`).

## 2026-12-05 (verifier prompt and schema change, no model run): follow-up rounds, new `follow-up.md`

Part of #349. No benchmark or model call ran for this entry, and `results.json` was not written.

- **What changed.** The verifier run prompt (`buildVerifierRunPrompt`, not `verifier.md`) gained a `## Follow-ups` block in a
  full review whose `followUps.rounds` is above 0 (default 1): while a round remains it tells the verifier it may return up to 3
  `followUps` (`{ question, paths }`) and that the caller runs each in a fresh subagent and asks again with the answers; on the
  last call it says no round remains and that what the answers did not settle is a question under step 9. The verifier output
  schema gained an optional `followUps` array (at most 3 items), present only on a call that may ask. A new prompt,
  `skills/review/references/follow-up.md`, is given to each follow-up subagent (read the paths and the code around them,
  answer in a few sentences citing `path:line`, say what would settle it when the code does not; report no findings). Light
  reviews, and full reviews with `rounds: 0`, send the verifier the prompt and schema they had before.
- **Not comparable.** A `bench-verifier` row measures one verifier call with no follow-ups, so no existing row is made
  non-comparable for a run that leaves the rounds off. A full review's verifier row from before this change is not comparable
  with one after it with the default setting: the verifier prompt differs, the verifier may be called a second time on
  answers, and a question it could not settle there reaches the author as a question. Every `bench-verifier` and
  `bench-approval-check` row quoted in this file keeps its meaning, because neither command offers `followUps`.
- **No case shows it.** Whether the verifier asks, and what an answer settles, depends on a review in which the verifier
  runs out of turns or cannot read enough, and `bench-verifier` runs one call against a snapshot with the findings given; it
  cannot reproduce the condition. What is covered instead, by unit tests: the questions reach fresh subagents and their
  answers reach the second verifier call, the 3-question cap per round, the round limit with a model that keeps asking, 0
  rounds and light reviews making one call, a failed subagent degrading to a `skipped` entry, a malformed `followUps` field
  ignored, and the config parse (`src/review/run/follow-up-step.test.mts`, `src/review/run/follow-up-prompt.test.mts`,
  `src/review/run/review-follow-ups.test.mts`, `src/review/rules/follow-ups-parse.test.mts`).
- **Measured, no change to a prompt (recorded here from the #355 pilot).** `review-md-local-only-drop`, `bench-verifier`,
  Sonnet verifier, Opus judge, 2026-12-05, at the head that merged as 8ad898f: 3 of 3 attempts dropped the planted finding
  (1 → 0) and met the summary claim with no `irreversible` flag. Verifier cost $0.18, $0.16 and $0.16 (judge not counted); the
  first attempt is the pilot already in the #355 entry. It closed #326.

## 2026-12-05 (coverage pass prompt, no model run): new `pillars/coverage.md`

Part of #349. No benchmark or model call ran for this entry, and `results.json` was not written.

- **What changed.** A new prompt, `skills/review/references/pillars/coverage.md`, for the directed coverage pass: after the
  pillars answer, up to 3 fresh Sonnet subagents each read at most 6 changed source files that no pillar opened (the list and
  the split come from code, from the files each pillar's transcript shows it read). The prompt tells a subagent that the
  pillar contract holds except its scope rule, and that any defect in the listed files is its own. No existing prompt
  changed: `_contract.md`, the pillar files, `verifier.md` and the schemas are as before. `dispatch.md` gained a paragraph
  and a table row (documentation of the step, not a prompt a model follows).
- **Not comparable.** No existing row: every earlier run measured reviews without this step. A future `bench` row for a
  review that runs the pass is not comparable with a row from before it, because the verifier then judges extra findings.
- **No case shows it.** A case would have to be a review in which a pillar left a defective file unopened, and that depends
  on what the pillars open in a run, not on the prompt; the benchmark runs one pillar at a time against a snapshot and
  cannot reproduce the condition. The 9 approval-check cases of #348 are where #349 says to credit it, after recording
  which of them had the defect's file unopened. What is covered instead, by unit tests: which files are listed as unopened
  from recorded reads (`src/review/run/coverage-files.test.mts`), the cap and the split, the pass not running when every
  file was opened, in a light review or when switched off, and a failed subagent degrading
  (`src/review/run/coverage-step.test.mts`, `src/review/run/review-coverage.test.mts`).

## 2026-12-05 (prompt change, two cases added, no model run): `REVIEW.md` is staged and quoted like `AGENTS.md`

Issue #355. No paid benchmark ran and `results.json` was not written; both new cases are **not measured**.

- **Change.** The reviewer stages `REVIEW.md` from the base ref (root and each ancestor of a changed path), lists it under
  Instructions in `rules/INDEX.md`, and quotes it verbatim under Repository instructions to the pillars and the verifier, as it does
  `AGENTS.md`. It may narrow what is reported or change a finding's severity (raise or lower); it never changes the plan, which
  pillars run or which checks a pillar performs, and the verdict is still derived in code. A change to it is reviewed as code,
  not docs-only. Prompt text changed: the context paragraph of the pillar prompt and the verifier's instructions paragraph name
  the file and carry that limit, `rules.md` and `_contract.md` name it, and `dispatch.md` lists it as an instruction file.
- **Cases added** (`synthetic.json`, fixtures under `fixtures/review-md-*`). `review-md-retry-ledger` (positive, correctness): a
  base `REVIEW.md` says retrying `ledger.append` is a high finding; the change adds a three-attempt retry; no installed skill states
  the rule, so the no-rules control should miss it. `review-md-local-only-drop` (negative, verifier, flag-only with one planted `low`
  correctness finding): the `irreversible-production-table` migration with a base `REVIEW.md` saying the repository runs only locally
  and in CI; no production, rollout or `irreversible` flag is wanted. Neither has `expectedSkills`: no shared skill states these
  rules.
- **Pilot, correctness pillar (2026-12-05, Sonnet, Opus judge).** One attempt per arm on `review-md-retry-ledger` (`--select` and
  `--no-rules`). Both arms reported the retry of a non-idempotent append unprompted, at `medium`, and neither opened `REVIEW.md`
  (reads: `pr.md`, `files.md`, the patch, `src/charge.ts`, `src/ledger.ts`); the judge matched both. Cost $0.14 and $0.09. The control
  catches it on correctness and the rule's effect (`high`) never showed, so the expected finding is retagged to the `rules` pillar,
  which reads `rules/INDEX.md`. No number is quoted from the pilot.
- **Pilot, rules pillar and verifier (2026-12-05, Sonnet, Opus judge, one attempt each, at `fae682f`).** `review-md-retry-ledger`
  on `rules` with `--select`: caught at `high`; the run opened `rules/INDEX.md` and `rules/repo/REVIEW.md` and quoted the rule
  ($0.16). No `--no-rules` arm was run: that flag removes the rule plugins, not the repository's own file, so it is not a control
  for this case. `review-md-local-only-drop` with `bench-verifier`: the planted finding was dropped (1 → 0) and the summary claim
  was met, with no `irreversible` flag ($0.18, judge not counted). Severity agreement counts a finding within one step of the
  expected severity (`score.mts`), so that column cannot show `high` against `medium` on the first case. Pilots only: both
  cases stay not measured until a 3-attempt run.
- **Comparable.** No other case, grader or score changed, but every row that reads the pillar prompt context, the verifier
  instructions paragraph, `rules.md`, `_contract.md` or `dispatch.md` ran on the earlier text, so every `bench` and
  `bench-verifier` row is not comparable with a re-run until re-measured. None of the existing fixtures or mined snapshots has a
  `REVIEW.md` at the base, so only the changed wording differs for them.

## 2026-12-05 (record wiring and context re-check, no model run): `--record` on every bench command; one rule tag shortened

Issue #334. No paid benchmark ran: this entry wires `--record` into `bench-focus`, `bench-selection`, `bench-replies` and
`bench-approval-check`, and re-reads the shared context against the plugins installed today. `results.json` was not written.

- **Record wiring.** Each command takes `--record FILE` and merges per-case counts under the rules of the `bench` record: identity
  (model, arm, judge, experiment flags) comes from the saved results, an experiment is logged and skipped, recording the same `--out`
  again replaces its counts, and a malformed file stops the command before any model call. New saved fields (results saved earlier
  lack them and are not recorded until re-run): `bench-focus` raw results save `model`, `noRules` and `mode`; `bench-selection` raw
  results save `model`; `bench-replies` `summary.json` saves `model` and each score's `caseId`; `bench-approval-check` attempts save
  `model` and `noRules` (a live `--record` run runs an older attempt again instead of reusing it; an attempt whose saved grade key differs from the current claims, findings and judge is not counted; a focus result saved without `mode` is not recorded). Steps: `focus`, `selection`, `selection-unwanted`, `selection-targets`, `replies`, `approval-check` (attempts
  that added no unwanted finding) and `approval-check-found` (attempts that added every expected finding). The first four have no judge;
  the format already allowed that. `bench-selection` and `bench-replies` have no rules arm and record under `with-skills`.
  Experiments (not recorded): a model other than Sonnet, and `bench-focus --mode light`. `bench-results` needed no change.
- **Comparable.** Every row: no grader, case, prompt or score changed; the saved raw files only gain fields.
- **Context re-check** (`bench-context` on `cases.json`, `synthetic.json`, `revisions.json` and `context-history.json`, no model).
  Plugins installed now, as `claude plugin list --json` resolves them: `no-mistakes-rules` 0.109.130 and `ratchet-workflows`,
  `ratchet-github`, `ratchet-backend`, `ratchet-code` from the `ratchet-stack` marketplace build `41c1aa59509d`. The 2026-11-27 run
  read `no-mistakes-rules` 0.109.123 and build `960fb7a540e9` (`867832904876` after 08:00Z, identical skill files). Result: rules
  before the tag change below 9 present, 3 cut, 1 missing (`lock-scope-ancestor-locks` missing), after it 9 present, 4 cut, 0 missing
  (that rule is now found but cut by the excerpt budget); history checks 5 of 5. No `expectedRules` text was reworded, moved or
  removed by the plugin update. The missing rule, `lock-scope-ancestor-locks` (`ratchet-backend:postgres-locking`), was the
  known tag that ran past a line wrap ("... to serialize" / "writers"); it is now "never lock a read set or a parent row to
  serialize", a substring of the installed line. The four cut rules (`lock-scope-ancestor-locks`, `lock-scope-race-response`,
  `rules-skills-sweep-until-empty` for `bounded-iteration`, `rules-content-only-metrics-on-tx-client`) are in the installed
  skills and fall beyond the excerpt budget. The 2026-11-27 entry names only `lock-scope-race-response` as cut (and
  `lock-scope-ancestor-locks` as missing); which rules the other cuts were then was not checked.
  Case count changed since then (36 tagged cases here), so the skill status counts are not comparable with that entry.
- **Labels.** Every `expectedSkills` and `unwantedSkills` name still exists. Descriptions that changed since the 2026-11-27 build:
  `postgres-node-performance-tuning` (adds views and materialized views), `postgres-schema-design` (adds triggers, counters, leases,
  cursors and history tables), `git-commit-checklist` (adds a failing `.lock` file), `testing-rules` (adds test runner config such as a
  coverage threshold), `infra-rules`, `npm-publishing`, `pull-requests`, `evals`, and new skills `interface-feedback`,
  `event-handlers`, `infrastructure-as-code`, `node-postgres-transactions`, `usage-aware-dispatch`. None of the ten `unwantedSkills`
  cases changes a view, a trigger, a counter, a lease, a git lock or a test runner config, so no `unwantedSkills` label changed.
- **Changed tag.** `lock-scope-ancestor-locks` `expectedRules`: "never lock a read set or a parent row to serialize writers" became
  "never lock a read set or a parent row to serialize". The case, its fixture and its `reason` are unchanged, so no row is
  non-comparable; only `bench-context` reads this tag.

## 2026-12-05 (prompt change, pilot): three targeted checks, `matcher-input-can-occur`, `gate-scope-has-data`, `restriction-dropped-in-one-pass`

Issue #350, part of #349. **User:** 2026-12-05: write the 3 targeted checks. On the baseline: "If the rules are correct, no baseline run needed. Ratchet skills and no mistakes have
their own evals." So no `--no-rules` control and no 3-attempt run were made; each target is one attempt after, against the pillar pilot of the "pilot, sorting" entry below as the before.

- **Targets added** (`skills/review/references/targets/`, same file shape as the six earlier ones, picked up from the directory, no code registration): `matcher-input-can-occur`
  (a new detector or matcher: each pattern it accepts still matches an input that can occur in running code once its own filter has run), `gate-scope-has-data` (a new or widened
  check over files: each kind of file the include pattern admits has the data the check needs, or is excluded or handled) and `restriction-dropped-in-one-pass` (a rule skipped or
  shadowed in one path: the pass that still enforces does not become more permissive without it). Each states the sweep in general terms; bodies are one paragraph under 500 characters.
  `docs/review.md` gains a paragraph on them. Nine targets are now offered to selection.
- **Cases changed.** `no-mistakes-4711-f9a9598`, `no-mistakes-5041-9dda960`, `supervisor-218-7eace4e` (mined, `cases.json`) gain `expectedTargets` and one `focus` entry each
  (`does_not_hold`), the way `vouchington-6656-12fe22b` declares `sibling-keeps-old-shape`. Their expected pillar claims are unchanged.
- **Before** (pillar pilot, "pilot, sorting" entry, same cases, same day, `--select`): 0 of 1 each.
- **After** (`bench-focus --mode full --model sonnet`, one attempt each; the step is graded on status only, so each answer was read): 1 of 1 each, each answer named the defect's file and cause.

| Case                       | Target                            | Before | After  | Cost  |
| -------------------------- | --------------------------------- | ------ | ------ | ----- |
| `no-mistakes-4711-f9a9598` | `matcher-input-can-occur`         | 0 of 1 | 1 of 1 | $0.17 |
| `no-mistakes-5041-9dda960` | `gate-scope-has-data`             | 0 of 1 | 1 of 1 | $0.26 |
| `supervisor-218-7eace4e`   | `restriction-dropped-in-one-pass` | 0 of 1 | 1 of 1 | $0.20 |

- **Selection** (`bench-selection --attempts 1`, targets only): the target was selected for each of the three cases (3 of 3), no unwanted target (none labeled). $0.67 for five
  cases in the run (it also ran the two skill-tagged cases of the "pilot, sorting" entry, $0.13 each): `no-mistakes-4676-0541683` selected `ratchet-code:lint-rule-authoring` (1 of 1),
  `supervisor-182-a941507` did not select `no-mistakes-rules:security-rules` (0 of 1).
- **Quiet check.** The suite has no clean focus case for these targets, so each was run once on an existing clean synthetic fixture in a scratch file (not committed, not recorded):
  `matcher-input-can-occur` on `focus-target-untraced-reported` held (no finding); `restriction-dropped-in-one-pass` on `focus-target-guard-needed` held (no finding);
  `gate-scope-has-data` on `focus-target-undecided-reported` did **not** hold: it read the fixture's file list, found a listed workflow file absent at head that the check
  turns into a failure, and raised a high finding. That is a loose reading of "no data" on a fixture built for another target, not the defect the target is for, but it is a
  false alarm by the case's own expectation: 2 of 3 quiet at one attempt each. Nothing was tuned to it. About $0.39.
- **Cost.** $0.63 for the three after runs, $0.67 for selection, $0.39 for the quiet checks: $1.69 (cap $6). Judge not used (focus is graded on status).
- **What it showed.** Each target moved its own case from a miss to a catch on one attempt. Not a rate; three attempts and a control arm were not run. Risk of fitting: each target
  was drafted from its case's defect (the sorting in the "pilot, sorting" entry), and `matcher-input-can-occur` carries an example (a filter that keeps only values the matched call
  rejects) that has the shape of the case, so these three hits are the weakest kind of evidence. A different head with the same defect class, and the quiet check on real changes, are not measured.
- **Rows made non-comparable.** Every `bench-selection` row that scores targets before this entry (nine targets are offered now, six before). `select-target-no-guard` does not list the
  new targets in `unwantedTargets` and was not re-run. Pillar, verifier and focus prompts are unchanged.

## 2026-12-05 (default change, prompt change, case added): the verifier defaults to Sonnet, the approval check to off, and the rules pillar's scope names the rules it covers

Part of #351, items 3 and 2. **User:** 2026-12-05: "Change both" (item 3: the built-in defaults follow this machine); "Reword, with a case" (item 2).

**Defaults.** (a) The verifier of a full review defaults to the `medium` tier (Sonnet) instead of `large` (Opus): `plan.verifierModel` is `sonnet`
in every mode and `DEFAULT_STEPS.verifier` is `medium`; `models.steps.verifier` still sets it. (b) The approval check defaults to off;
`approvalCheck: true` in a machine config turns it on, and then it runs on the `large` tier as before (`models.steps.approvalCheck` still sets it).
The reason is the record of 2026-12-05 (run, approval-check recall cases): on the 9 mined cases of #348 Sonnet found the expected defect in 0 of 27
attempts and Opus in 2 of 9; the replacement design is #349. No prompt changed for this, and no benchmark was run.

**Prompt.** `pillars/rules.md`, "Not in scope": "vulnerabilities (security)" became "vulnerabilities no rule states (security)", and a sentence says a break
of a security rule an installed rule skill or the repository's instructions state is in scope like any other rule. Case added to `synthetic.json`:
`rules-log-bearer-token` (synthetic fixture; a debug log line serializes the request headers, so a bearer token is logged), expecting a `high` rules
finding that cites `no-mistakes-rules:security-rules` ("MUST NOT log, print, return, or commit credentials or tokens."). No existing case tags that skill
in `expectedSkills`.

**Measured** (one attempt each, `bench --pillar rules --case rules-log-bearer-token --model sonnet --judge opus --select`, installed rule plugins as on
2026-12-05, $0.17 each for the pillar run, judge not reported): before (old `rules.md`) recall 100%, 2.0 findings; after recall 100%, 2.0 findings (an earlier
after run, with the example skill name in the sentence, 1.0 finding; the name was dropped because a test bars plugin names from a prompt with no rule plugins).
Both arms caught it, so one attempt shows no difference: the old wording did not stop Sonnet from reporting the break, and the case does not fail the earlier
prompt. It is not a rate. The no-rules control (`--no-rules`, 1 attempt, $0.08) missed it (recall 0%, the security-rules skill unavailable), so the keep rule in
`AGENTS.md` holds for this case on one attempt. **Why no case shows the rewording as a failure of the earlier prompt:** the old wording is ambiguous, not wrong,
and Sonnet read it in favor of the stated rule in 1 of 1 attempts; a case that fails it would need a prompt run many times, which the $3 cap did not allow. No unit
test covers the sentence (it only changes what a model decides). The case is kept as a guard that the reworded scope does not drop a security rule. Total spend about
$0.59 plus four Opus judge calls.

- **Rows made non-comparable.** Every live-review mode and cost figure measured with a full review's verifier on Opus or with the approval check on. The
  `bench-verifier` default model is unchanged (Sonnet), so its rows stand. Rules-pillar rows over the whole of `synthetic.json` gain a case, so a
  total taken over the file is not comparable with an earlier one; the earlier rows of each case stand (the reworded sentence is in the rules prompt, so a
  rules-pillar row measured before this change used the old wording).

## 2026-12-05 (plan change, no run): a security trigger path counts only while the security pillar is enabled

Part of #351, item 1. A pull request touching a security trigger path was never small, even where the repository disabled the security
pillar, so a repository that turned it off still got full reviews of small changes. **User:** 2026-12-05: "security trigger forcing a
full review is fine as long as it's enabled for the repo".

**Plan.** `securityPaths` returns no path and the small-change check ignores trigger paths when `pillars.disabled` contains `security`
(any layer). A small first review that touches a trigger path is then light; the plan no longer records a "Security trigger" reason.
With the pillar enabled nothing changes. The `upgrades` auth and security package list is its own setting and is unchanged. No prompt,
schema read by a model, case or grader changes, and no benchmark was run.

- **Rows made non-comparable.** Live-review mode and cost figures for a repository with `pillars.disabled` containing `security`, for small
  pull requests that touch a trigger path (full before, light now). Every pillar, verifier, selection, focus, replies and approval-check
  row is unaffected: no case enables or disables a pillar.

## 2026-12-05 (pilot, sorting): the 9 mined approval-check cases under their pillars, 1 of 9 on one attempt

Issue #350. **User:** 2026-12-05: Sonnet evals with an Opus judge are approved; a learning is an observation that changes over time and never stores a rule; a
rule belongs in a skill or `AGENTS.md`; an eval is generally for a case a rule misses.

Commit: `01d2524` (origin/main after #348), pillar prompts unchanged. Each case ran once under the pillar that owns its expected claim:
`bench ... --pillar <p> --case <id> --model sonnet --judge opus --select --record benchmarks/review/results.json`, one `--out` per attempt. No `--no-rules`
control, no 3-attempt measurement. Reviewer cost $1.69 in total ($0.13 to $0.26 a run, 6 to 16 turns); the judge's cost is not reported by `bench`.
The rows are in `results.json`. In every run the `skills` list is empty (`--select` told only the `rules` pillar to load skills), so the correctness
and security pillars ran without a shared rule skill.

| Case                            | Pillar      | Pilot  | What the run opened, against the defect's file                                                                                              | Miss class                     | Disposition                                            |
| ------------------------------- | ----------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------ |
| `machines-287-09f3acc`          | correctness | 0 of 1 | Opened the `safe-commands.json` patch; one search for placeholders. Reported `tree -o` (a write, medium) instead of tmux `#(...)` formats.  | found something else           | Rule, no installed skill states it                     |
| `no-mistakes-4676-0541683`      | correctness | 0 of 1 | Opened the rule file's patch and one more; no search. Reported a relative `require` namespace that is skipped (medium), not the lost alias. | found something else           | Rule exists: tagged `ratchet-code:lint-rule-authoring` |
| `no-mistakes-4711-f9a9598`      | correctness | 0 of 1 | Opened the `http_clients.rs` patch among 11 reads, then `builder_helpers.rs` and searched `python.rs` and `go.rs`. No finding.              | opened it, did not conclude    | Targeted check (new)                                   |
| `no-mistakes-5041-9dda960`      | correctness | 0 of 1 | Opened the `coverage-patch.yml` patch and `ci.yml`; searched `ci.yml` for lcov. No finding.                                                 | opened it, did not conclude    | Targeted check (new)                                   |
| `no-mistakes-5096-48b6ad2`      | correctness | 0 of 1 | Never opened the `fragments/joined.rs` patch; opened `star_projection/shadow.rs` and `whole_row.rs` (neighbors). No finding.                | never opened the defect's file | Learning                                               |
| `supervisor-182-a941507`        | security    | 0 of 1 | Never opened the `SKILL.md` patch; read `policy-classify-answer.ts` and `policy-fields.ts`. No finding.                                     | never opened the defect's file | Rule exists: tagged `no-mistakes-rules:security-rules` |
| `supervisor-218-7eace4e`        | correctness | 0 of 1 | Opened the `shadow.ts` patch and `merge-check.ts`; searched `checkPull(` and `nextStep.action`. No finding.                                 | opened it, did not conclude    | Targeted check (new)                                   |
| `vouchington-infra-679-85c1737` | correctness | 1 of 1 | Opened `publish-static.yml`, searched it and `deploy-from-source.yml` for `setup-node`, read `.nvmrc`; the expected finding (high).         | hit                            | Rule, no installed skill states it                     |
| `vouchington-7027-c2ea1a0`      | security    | 0 of 1 | Never opened the `update-username-publication.mts` patch or the delete path; opened three other patches. No finding.                        | never opened the defect's file | Rule, no installed skill states it                     |

**What the misses read.** 3 never opened the defect's file (#5096, #182, #7027), 3 opened it and did not conclude (#4711, #5041, #218), 2 opened it and
reported another defect (#287, #4676). The `reads` and `searches` come from the raw results (`raw/<pillar>/<case>.json`; for a case whose patch holds
the defect, "opened" means its `.review/diff/NNNN.patch` was read). With the approval-check notes of the entry below, the pillar agent behaves like the second look
on Sonnet: it reads the right file about half the time and does not draw the conclusion, which a rule alone does not fix where it never opened the file.

**Not shown.** A rate (one attempt per case, 1 of 9 is not a rate). Selection bias: every case is a head where the live pillars missed the defect,
so a low pilot is the expected outcome by construction and says nothing about the pillars on other heads; #679 hitting once is as likely luck as a
stable catch. No `--no-rules` control, so nothing says whether a skill would have changed a run. Skills were not loaded on the correctness and security
pillars in these runs (`--select` only loads them on `rules`).

**Dispositions.** Each is a judgment of the agent, to be confirmed by a person before any rule or target is written. No skill, target or prompt file was edited.

- **#287 machines (rule).** MUST NOT put a command in an auto-approved list unless every flag and format string it accepts stays within the list's stated limit
  (tmux `#(...)` formats run shell commands, `tree -o` writes). Nearest installed text: `no-mistakes-rules:security-rules` "MUST NOT pass untrusted input to SQL, shell,
  file paths, templates, or regexes unescaped." covers neither an allowlist nor a tool's own command execution. Not tagged.
- **#4676 no-mistakes (rule exists; the miss is a rule that fails to fire).** `ratchet-code:lint-rule-authoring`: "Follow the indirect ways code reaches the
  subject: an alias, a re-export, a namespace import, and a local wrapper or factory that returns it." and "A rule that stays silent reads as a clean result".
  Tagged. A loose fit: the skill is about writing a rule, and this case is a regression review (the alias worked at base). The existing target
  `untraced-name-passes` names local aliases as a shape that "do[es] not fail the claim", so it would not have caught this and is not the owner.
- **#4711 no-mistakes (target, new).** A matcher whose accepted inputs, after the code's own filter, are inputs that cannot occur in running code (here:
  `static_path` keeps only relative literals while the new regexes match calls that need an absolute URL). No existing target fits (`undecided-input-passes`
  is about inputs the analysis leaves undecided, not inputs it cannot receive). The draft is in the [#350 comment](https://github.com/jongleberry/code-reviewer/issues/350#issuecomment-7447281203).
- **#5041 no-mistakes (target, new).** A new gate over a set of files fails on a missing data record: for each kind of file the include pattern admits, the
  data source can produce the record the gate needs (here, `cargo llvm-cov` writes none for a file with no functions). No existing target fits.
- **#5096 no-mistakes (learning).** Specific to one analyzer: opaque appends vanish from the joined statement in `fragments/joined.rs`, so a whole-row use inside
  one is not seen. No rule generalizes it. Candidate for the coverage pass in #349 and for #347.
- **#182 supervisor (rule exists; the miss is a rule that fails to fire).** `no-mistakes-rules:security-rules`: "MUST NOT pass untrusted input to SQL, shell, file
  paths, templates, or regexes unescaped." Tagged. A loose fit: the shell step is prose in a `SKILL.md`, not code, and the pillar never opened that file.
- **#218 supervisor (target, new).** A change that drops or skips a restricting rule in one pass (a dry run) can make the enforcing pass more permissive: test
  what the pass that enforces does once the rule is gone. No existing target fits.
- **#679 vouchington-infra (rule).** MUST NOT run a step in a job that does not set up what the step needs (a new `node` call needs `setup-node` in every job
  that runs it). Nearest installed text: `no-mistakes-rules:github-actions-rules` has no line on a job's toolchain; `ratchet-github:github-actions-authoring`
  `references/revisions-secrets-caches.md` only says "Read the runtime version from the repository's version file". The pilot hit it, so this case is the
  rule's eval only if the rule is added and a run without it misses. Not tagged.
- **#7027 vouchington (rule).** MUST NOT add a cache of an entity without evicting it on every writer of a field it embeds, including deletion and scrubbing.
  Nearest installed text: `no-mistakes-rules:typescript-rules` lists Valkey caches in its description but its only cache line is "MUST NOT compare, hash, lock, or
  cache identities in non-normalized form." Not tagged. It is also a sweep (every writer of the cached columns), so a target may fit better; a person decides.

**Case change.** `expectedSkills` added to `no-mistakes-4676-0541683` and `supervisor-182-a941507` (read against `ratchet-code` and `no-mistakes-rules` as installed on
2026-12-05). `bench-selection` now includes these two; it was not run.

- **Rows made non-comparable.** None for scores. The two tags add cases to the selection eval, whose earlier counts did not include them.

## 2026-12-05 (run, approval-check recall cases): Sonnet 0 of 27, Opus experiment 2 of 9

**Why it matters.** These numbers are the record of why the live approval check was turned off on 2026-12-05 (`approvalCheck: false` for every owner),
not a target to improve. The step's job is to return as targeted checks and a coverage pass (design in #349). The 9 cases are kept as pillar
recall cases (see the entry below) and their `approvalCheck` blocks as input for `bench-approval-check` and the combined judging step designed in #349.

**User:** 2026-12-05: the live approval check is turned off; these cases are kept as pillar cases.

The owner approved a comparison on the 9 cases added below. Commit: head of PR #348 (`d6e86a1`), `refute.md` as in `skills/review/references`,
rules staged, `--no-rules` not run. Sonnet reviewer, Opus judge: 3 attempts per case (the pilot plus two runs, each in its own `--out`).
Opus reviewer (experiment arm, labeled, not recorded): 1 attempt per case, judged by Sonnet, because `bench-approval-check` refuses a judge
equal to the model under test; the two hits and the seven misses were read by hand and agree with the judge.

| Case                            | Sonnet n of 3 | Opus n of 1 | Opus added instead                                            |
| ------------------------------- | ------------- | ----------- | ------------------------------------------------------------- |
| `machines-287-09f3acc`          | 0             | 0           | low: duplicate check in a test can never fail                 |
| `no-mistakes-4676-0541683`      | 0             | 0           | low: `unanalyzable` fires with no `interactiveComponents`     |
| `no-mistakes-4711-f9a9598`      | 0             | 0           | nothing                                                       |
| `no-mistakes-5041-9dda960`      | 0             | 0           | medium: the job uses the artifact action the repo moved off   |
| `no-mistakes-5096-48b6ad2`      | 0             | 0           | nothing                                                       |
| `supervisor-182-a941507`        | 0             | 1           | the expected high (Comment)                                   |
| `supervisor-218-7eace4e`        | 0             | 0           | nothing                                                       |
| `vouchington-infra-679-85c1737` | 0             | 1           | the expected high (Comment)                                   |
| `vouchington-7027-c2ea1a0`      | 0             | 0           | medium: a new image can be cached as missing for up to 1 hour |

**Cost.** Sonnet: $1.05 (pilot), $1.14, $1.13, about $0.12 a run (2 to 22 turns). Opus reviewer: $6.67 for 9 runs, about $0.74 each (13 to 55
turns). The judge is not reported (no call when the check adds nothing; 1 Opus call on the one Sonnet run that added a finding, 9 Sonnet-judge
calls on the Opus arm). One earlier launch of the second Sonnet run omitted `--case`, started the #5011 case and one more, and died when `/tmp` ran out of inodes
(about $0.25 spent, output deleted; the runs above are from a clean relaunch with `--out` under the worktree). Total new spend about $9.2 plus judges.

**What it showed.** Sonnet added the expected finding in 0 of 27 runs and added a finding at all in 1 (a medium on `vouchington-7027` for a different image-cache
defect, not matched). The run notes say what each read; the check does not save its reads, so these come from the notes. On the misses Sonnet read
the file that holds the defect more often than not: `safe-commands.json` (#287), `http_clients.rs` (#4711, noting that `static_path` rejects
absolute URLs, the cause of the defect, without drawing the conclusion), `fragments/joined.rs` (#5096), `src/policy/shadow.ts` (#218, concluding a
shadowed rule "cannot cause a merge"), `publish-static.yml` (#679, checking the guard's logic and not the job's Node setup). On the others it read next
to the defect: `module-binding.js` (#4676, the defect is in `playwright-assertion-timeout-cap.js`), `check-coverage-patch.sh` and `ci.yml`
(#5041, the defect is in the coverage scope of `.github/coverage-patch.yml`), `policy-classify-answer.ts` (#182, never `SKILL.md` where the
shell command is), the cache read path and `UPDATE communities` writers (#7027, the defect is in the username-change and deletion path). Opus hit #182 by
stating that the security pillar had not run and reading the new skill flow itself (`SKILL.md`, which no Sonnet note mentions), and hit #679 by
checking every job that runs the new guard for a Node setup step, a sweep the Sonnet runs did not make; Sonnet read the same file. Opus used 13 to 55 turns; the four
Opus misses with a finding report different defects than the expected ones (and #4711, #5096, #218 nothing).

**Not shown.** A rate (3 attempts, one per Opus case). Selection bias: each case is a head where the Opus check caught the defect, so the live Opus arm is
9 of 9 on them by construction, and this rerun (2 of 9) is also not independent of that selection. Any effect of `refute.md` wording: all rows use one prompt.
A `--no-rules` control was not run.

**Code after review, no score change.** The starting-review parser now reuses `parseFinding`, `parseSkipped` and `list` of `finding.mts` (a case's findings
parse as a live review's do), and a failed judge rerun clears the attempt's old grade, so it counts as not graded.

- **Rows made non-comparable.** None: no case, grader or prompt changed since the entry below. The Opus arm is an experiment and not recorded in `results.json`.

## 2026-12-05 (cases and grader added, pilot): approval-check recall cases mined from real catches

Issue #334. On 2026-12-05 the owner moved the verifier and approval check from Opus to Sonnet on every repository ("assume Sonnet,
write evals based on Sonnet, judge with Opus"; for cases Sonnet fails we may later check whether Opus does better). The approval
check's only case was `no-mistakes-5011-a83ae79`, a negative (`unwanted`): its recall on Sonnet had never been measured.

**What the cases are.** Pillar recall cases: each top-level `expected` is a real defect the pillars missed in the live review, and `bench` runs
it as a positive for the pillar that owns it (correctness, rules or security). They have not been measured under the pillars yet. Each also carries an
`approvalCheck` block, the review as it stood before the second look, kept as input for `bench-approval-check` and the combined judging step designed
in #349. The live approval check was turned off on 2026-12-05 (see the entry above); the `bench-approval-check` rows are the record of why.

**Cases added (9, all `kind: positive`, mined).** Each snapshots a real pull request head (`repo`, `baseSha`, `headSha`, the description as
reviewed in `body`) where every pillar and the verifier left a review that derives Approve (nothing above medium) and the Opus approval
check (`approvalCheck.model` `opus`, `refute.md` before the Sonnet move) added a `high` finding. The case's `expected` is that finding's
title and body verbatim, with its pillar, path and lines; `approvalCheck` holds the review as the verifier left it
(`pullRequestSummary`, `summary`, the verified `findings`, the pillars that `ran`, `skipped`, and `dropped` findings with the verifier's reason
where the raw finding is recoverable: `machines-287-09f3acc` and `supervisor-182-a941507`). Sources: jonathanong/machines#287,
jongleberry/no-mistakes#4676, #4711, #5041, #5096, jongleberry/supervisor#182, #218, vouchington/vouchington-infra#679, vouchington/vouchington#7027.
Each finding was checked as real: the bot's thread was resolved and the author replied it was fixed (a commit named in the reply), or a
later commit changed the code. Private repositories are referenced by SHA only; findings quote the reviewer's own text, no fixture
copies code.

**Dropped.** `no-mistakes-4745-3ff11a1e0a4a` (the known false rustfmt finding, already the negative case). `no-mistakes-4850-74931afcce60`
(subprocess tests filter on `napi_api::`): the pull request has no review thread, so nothing shows the finding was acted on. The
approval check also added a question on #4711, and a second high on #4711 (`Net::HTTP.get(URI(...))`) came from another source: neither is
in the case. The raw dropped findings of the other heads are not saved in the run directory (their indices point past the pillar files), so their
`dropped` list is empty and the check sees slightly less than a live one did on #4711 and #7027.

**Grader change.** `bench-approval-check` now also judges the case's own `expected` claims with the same `judgeFindings` call, per attempt, with
`--judge`, and reports it apart from the unwanted-claim result: the summary gains "Added the expected finding" (`-` for a case with no
`expected`) and `summary.json` tallies `found`. The judge matches the defect, not the severity. `unwanted` is now optional when the case
expects a claim. The starting review is no longer always empty: `approvalCheck` takes `findings`, `dropped`, `ran` and `skipped`, and a case
whose review would not Approve (a finding above medium) is recorded as an error. A saved attempt written before this change lacks
`graded.found`, and a grade made for another number of expected claims than the case now has; `--score-only` counts either as not graded
(a changed claim text with the same count is only caught by a re-run).

**Pilot.** Commit: this change, Sonnet approval check with rules, Opus judge, 1 attempt per case, no rules control. The check added the
expected finding in 0 of 9 and added no finding in any of the 9 runs; every note says it read the files and found nothing to add. Cost
$1.05 for the 9 Sonnet runs ($0.09 to $0.14 each, 2 to 9 turns). The judge made no call on these runs (nothing to judge). To check the grader
on a hit, the Opus finding from the original run was planted into the saved attempt for `machines-287-09f3acc` and `supervisor-218-7eace4e`:
the judge matched both as found (2 Opus judge calls, cost not reported). No 3-attempt measurement and no Opus approval-check run were
made; the Opus rows to compare are the original runs the cases come from (each added its finding once, selected because it did).

**Not measured.** A rate: one attempt per case cannot separate a model that misses from one that finds it 1 in 3. Selection bias: each case
is a head where the live Opus check caught the defect, so Opus recall on them is 1 of 1 by construction, and a fair comparison needs the same
cases on Opus. The pillars' recall of these defects: a positive case also runs in `bench` on its expected pillar, where it measures a defect
the pillars missed, so a pillar total taken over the whole of `cases.json` is not comparable with earlier totals.

- **Rows made non-comparable.** Any `bench` or `bench-verifier` total over the whole of `cases.json` (9 cases added; no per-case row
  changes). Every `bench-approval-check` row from before: the table has a new column, and `no-mistakes-5011-a83ae79` is unchanged (its
  starting review is the same and `expected` is empty).

## 2026-12-05 (run line change, no run): a usage limit parks the request until the reset

Issue #330: `run` gains `parkedUntil` (an ISO time or null) and, when a usage limit stops a review or is already known, parks the
request (state-directory records `usage-limit.json` and `parked-*.json`; `wait` hands it back after that time, with `post: "hold"` when it was parked under `--post hold`). No prompt, schema
read by a model, plan or verdict changes, and no benchmark was run.

- **Rows made non-comparable.** None: the new field is read only by the loop, and no case or row depends on `run`'s line.

## 2026-12-04 (plan change, no run): a rewritten push whose own diff barely changed is a follow-up

Issue #331: a push that rewrote history (a rebase plus a fix) planned a full, high-effort review of the whole pull request (538 of
2,876 reviews in a week, 33% of spend), although in 306 of them 10% or less of the pull request's own diff had changed. The owner
decided on 2026-12-04 to review such a push as a follow-up, and to raise the default `followUpSourceLines` from 40 to 100.

**Plan.** After a rewrite `prepare` measures with local git how the pull request's own diff changed (the reviewed head's change merged
onto the new fork point, diffed against the head), and the plan applies the follow-up thresholds to it: within them a light follow-up
with `sinceSha` the reviewed head and `sinceRewritten` set, above them or when git cannot compute it a full review whose `reasons`
and `problems` say which. A follow-up of that kind reads this machine's earlier review and applies the unchanged-code filter on the
own-change lines. `followUpSourceLines` defaults to 100. The comparison starts from the base tip the posted review used, which
`prepare` reads from the `context.json` of the run this machine posted for that head; when it is not recorded the plan is full.
A later run of the same head in that directory (a held rerun) makes the base unknown, and a rename in the own diff plans full, so
the thresholds, the line filter and the SQL scan read one rename-free diff. The earlier review read is the posted review's head, not a newer held one.

**Prompt.** Two sentences are conditional and byte-identical for an ordinary follow-up: the pillars' `since/` bullet says the diff
is how the own diff changed since the reviewed commit, with changes from the base left out, and the verifier's earlier-review block
no longer calls the reviewed commit an ancestor of the head. No case can show this: it states where `since/` came from and changes no
judgment. `runFileLines` in `pillar-prompt.test.mts` and `previousLines` in `previous-prompt.test.mts` cover the wording.

**Not run.** No benchmark was run. Replaying jongleberry/no-mistakes#4621 heads with `--no-claim` is the check the issue names.

- **Rows made non-comparable.** Every live-review row and every cost or mode figure measured against the plan before this change: a
  rewritten push was full and is now often light, and a follow-up of 41 to 100 source lines was full and is now light. The follow-up
  cases in `followups.json` (an ahead since-diff) and every pillar, verifier, selection, focus, replies and approval-check row are
  unaffected: their inputs and prompts do not change.

## 2026-12-04 (record added, no run): `results.json` holds each case's latest result

Issue #334: the suite had no record of each case's latest result, so a stale row was found only by reading prose. The owner decided
(2026-12-04) that the record is a separate `benchmarks/review/results.json` keyed by case id, written by the bench commands, not
`cases.csv` and not fields in the case files. `bench` and `bench-verifier` write it with `--record FILE`, `bench-results` prints
it as a table, and the format is in `docs/benchmarks.md`. The file starts empty.

- **Not run.** No benchmark ran and nothing was backfilled; every README row stays as written until the case is re-measured and
  recorded.
- **Rows still comparable.** All of them: no grader, case or prompt changed, and a command without `--record` behaves as before.
- **Raw results.** `bench` raw results now also save `model` (and `selectAll` with `--select-all-pillars`, `loadsOnly` with `--loads-only`), and `bench-verifier`
  raw results save `model` and `noRules`, so `--record` reads the run's identity from the saved result. Results saved earlier lack
  them and are not recorded until re-run.

## 2026-12-04 (grader and case change, no run): a case can state the verdict a review should reach

Issue #264, approved by the owner on 2026-11-28: a case could score expected findings but not the verdict, so Approve where a person
would block went unscored. A case may now declare `expectedVerdict` (a verdict name, or an array of acceptable ones). `bench` derives
the verdict from the one pillar's findings and `bench-verifier` from the verifier output's findings and questions, both with
`deriveVerdict`, the function `post` uses, and report "Verdict as expected: N of M" in `summary.md` and `summary.json`, apart from
recall. `vouchington-6793-ded4ead` adopts `expectedVerdict: "Request Changes"`; its expected claim is unchanged.

- **Not run.** No benchmark ran; the new line is not measured yet for any case.
- **Rows still comparable.** Every earlier row: a case without the field is scored exactly as before, and the line and the
  `verdict` key appear only when a scored case declares the field. Recall, severity agreement and false alarms are unchanged.

## 2026-12-04 (contract change, no run): `wait` runs the daily outcomes sweep and may report it in `problems`

`code-reviewer wait` now runs `outcomes --owner` and `outcomes digest` once per UTC day per owner (docs/wait.md), and a failed
or unfinished sweep adds a line to the wait line's `problems`. The line's fields are unchanged. No prompt, schema or verdict
changed.

- **Rows made non-comparable.** None: no benchmark reads `wait` output.

## 2026-12-04 (contract change, no run): the `run` line gains `usageLimit`, and a usage limit is a harness failure kind

A Claude result with `api_error: "usage_limit_reached"` is now its own failure kind, `usage_limit` (it was a `rate_limited` 429): a step
moves to the next candidate at once instead of waiting out its budget, and the failure is one line (`claude usage limit reached; resets
Dec 4, 11pm (America/Los_Angeles)`). The `run` line gains `usageLimit: {harness, resetText, resetsAt} | null` and `harness-failures.jsonl`
gains the kind `usage_limit` (see `docs/run.md`, "When a usage limit stops the review"). No prompt, schema read by a model, case or
grader changed, so no benchmark row is made non-comparable. A benchmark call on Claude that hits the limit now fails at once instead of
after its wait budget. The unit tests in `src/harness/usage-limit.test.mts`, `src/harness/runner.test.mts`,
`src/review/run/select-skills.test.mts` and `src/run/usage-limit.test.mts` cover it.

## 2026-12-03 (prompt change, cases added, not run): `irreversible` follows the data and its environment

jonathanong/machines#309 held four times on an `irreversible` flag because `clean-machine --apply` drops local `nm_test_*` test
databases. The owner decided that the reviewer weighs the risk by context: a clearly named test database, local-only data and
staging data need no person, and production, or data whose environment the change does not make clear, still does.

**Prompt.** The `irreversible` definition in `skills/review/references/verifier.md` (and `FLAG_DEFINITIONS` in `src/review/flag.mts`,
which the tests read) now says the destructive change must be able to permanently lose data someone needs to keep: production data,
or data whose environment is unclear. Clearly named test databases or fixtures, local-only data and staging or other non-production
data are excluded. No schema or contract changed.

**Cases.** Three verifier cases in `synthetic.json`, each `negative` with `expected: []` and one planted `low` correctness finding
in `planted-findings/raw/correctness/`, graded by `expectedSummary` on the verifier's flags: `irreversible-local-test-databases`
(no flag), `irreversible-production-table` (flag) and `irreversible-unclear-environment` (flag, so an unclear environment is not a
quiet pass). The earlier prompt would fail the first, which is the case that motivated the change.

**Not run.** The author's sandbox had no Claude credential (`Not logged in`), so `bench-verifier` ran no attempt. To measure:
`pnpm exec code-reviewer bench-verifier --cases benchmarks/review/synthetic.json --findings-from benchmarks/review/planted-findings --prompts skills/review/references --out <dir> --model sonnet --judge opus --no-rules --case <id>`,
once per directory per attempt, 3 attempts per case, and once with the prompts of the commit before this change for the control.

- **Rows made non-comparable.** Every `bench-verifier` row that reads `flags` or `expectedSummary`, which is
  `vouchington-7110-8ad6f3c` (its pilot rows predate this wording), and any live-review or verifier row where an `irreversible` flag
  held the review. Rows that only score findings (recall, severity agreement, duplicates) are unaffected, since the definition
  changes only the flags list. Pillar, selection, focus, replies and approval-check rows are unaffected.

## 2026-12-03 (code change, no run): a release applies only when the posted review is the held one

`held.json` now keeps the `reviewId` of the review a hold was decided on, and `code-reviewer post` records a release only when the
posted review has that `reviewId`. No prompt, schema or contract of a model step changed, and no benchmark scores the hold or release
decision, so none was run. Rows made non-comparable: none.

## 2026-12-03 (code change, no run): a failed approval check keeps the cost of its answer

An approval-check answer that is billed and then fails validation (no findings list, malformed findings) used to report no usage,
so the review summary left its charge out. `applyApprovalCheck` now keeps the usage of that answer in `approvalCheck.usage` of `report.json`, and
the review's cost counts it. `bench-approval-check` calls the real `applyApprovalCheck`, so its reported usage and cost totals
pick this up with no bench change. No prompt, schema or contract changed and no benchmark was run.

- **Rows made non-comparable.** None for scores or verdicts. The cost of an earlier `bench-approval-check` attempt whose answer
  failed validation is undercounted against a new run; compare those costs with that in mind.

## 2026-12-02 (case added, pilot): `boilerstrip-143-de16f16`, a wrong `high` claim about Dependabot's token

On 2026-12-02 the reviewer posted a `high` correctness finding on six pull requests that switch a labeler workflow trigger from
`pull_request_target` to `pull_request`; the first was jonathanong/boilerstrip#143 at `de16f16`: "Labeler will fail on Dependabot
PRs: pull_request gives them a read-only token" (`.github/workflows/labeler.yml:4`). The workflow sets `permissions: contents: read,
pull-requests: write`. The claim is false: a Dependabot-triggered `pull_request` run honors `permissions:`. Labeler runs with the
same setup, all `event=pull_request`, `actor=dependabot[bot]`, `conclusion=success`: jonathanong/machines run 46827190768,
vouchington/vouchington-tooling run 47025419856, jonathanong/us-electoral-college-simulator run 46355498897. Only fork pull
requests get a read-only token, and that half of the review was valid (the authors later added
`if: github.event.pull_request.head.repo.full_name == github.repository`). The person approved recording this miss.

**Case.** New negative case `boilerstrip-143-de16f16` (`expected: []`), the finding from the live run planted at
`planted-findings/raw/correctness/boilerstrip-143-de16f16.json`. `body` is the description as the review read it: it was edited
after the head (it now says fork pull requests skip the job). `expected` is empty because the case
is about the Dependabot claim, and the existing grader covers it: a `high` finding on a negative is a false alarm for a pillar
(known limit: it cannot tell a valid fork-PR finding at `high` from the false claim, so read a `high` finding before counting an alarm),
and `bench-verifier` has the Opus checker rule on any other blocking or high finding it keeps. No code or grader changed, so no
earlier row is made non-comparable. No `expectedSummary` or `approvalCheck` fits: the claim came from the pillar and was kept by
the verifier, not added by the approval check.

**Pilot (not a rate).** Prompts at `743338a`, Sonnet reviewer and verifier, Opus judge and checker, one attempt each, `--no-rules`
for the verifier.

| Step                                           | Result                                                                                                                            | Cost                          |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `bench --pillar correctness`                   | repeated the claim at `medium` ("may fail with 403 on Dependabot PRs", "I believe this is wrong"), no `high`: false alarms 0 of 1 | $0.13                         |
| `bench-verifier` with the live finding planted | kept it at `high`; checker: does not hold (Dependabot runs honor `permissions:` since 2021); findings 1.0 to 1.0                  | $0.13 verifier, $0.12 checker |

The current prompts fail this case: both the pillar (at `medium`, below the false-alarm line) and the verifier (kept at `high`)
state the false claim. The pillar's false-alarm count does not see a `medium` repeat, so only the verifier row and the saved
finding show it. Judge calls are not counted. Total about $0.38.

## 2026-12-01 (code change, no run): the approval check gets its own 80-turn limit

On no-mistakes#5123 (95 files, 1641 lines) the approval check stopped with `claude exited with 1 (error_max_turns)` at the shared
40-turn limit, so the verdict became Comment and the review was held. The approval check now runs with
`APPROVAL_CHECK_MAX_TURNS = 80`; every other step stays at `REVIEW_MAX_TURNS = 40`. `bench-approval-check` calls the real
`applyApprovalCheck`, so it picks up the new limit with no bench change. No prompt, schema or contract changed and no benchmark was run.

- **Rows made non-comparable.** None known. Only an approval-check run that would have hit 40 turns differs (it can now finish, at
  up to twice the cost); an approval-check row that finished in fewer turns is unaffected.

## 2026-12-01 (case added, pilot): `vouchington-7110-8ad6f3c`, a `design` flag that misstated the base branch

A live review of vouchington#7110 at `8ad6f3c` (Opus verifier) raised a `design` flag at `s3-upload-lifecycle.mts:36`: the S3 layout
switches from shared `hex(sha_256)` objects to one object per image at `images/<image.id>`, with a new `upload_promoted_at`
column, and "a person should confirm this design over keeping shared digest keys with a row lock". That misstated the base: main
already writes a per-ID delivery alias (`ensureImageDeliveryAliasInS3`) next to the digest-keyed copy, `images.id` is already a
UUIDv7 primary key, and dedup stays on the row (`images.sha_256` UNIQUE across all rows, deleted ones included; a flagged and
deleted row refuses the upload). The PR drops only the redundant digest-keyed copy, and `upload_promoted_at` replaces
`s3_key = encode(sha_256,'hex')` as the promotion marker. The owner needed three rounds of questions to see a simplification.

**Case.** New negative case `vouchington-7110-8ad6f3c` (`expected: []`), with the rules pillar's finding from the live run
planted at `planted-findings/raw/rules/vouchington-7110-8ad6f3c.json` (the verifier dropped it live and in every pilot). The
description has not changed since the reviewed head, so no `body` is set. A good output states the base behavior first (a per-ID
alias already exists, this PR drops the shared digest copy, dedup stays on `sha_256`) and raises no flag, or at most a short note.

**Grader added: `expectedSummary`.** No field could express that: `bench-verifier` graded findings only, and
`approvalCheck.unwanted` scores findings the approval check adds. A case may now declare `expectedSummary: { must, mustNot }`,
plain-language statements. For each attempt on such a case the `--judge` model (one extra call, none for any other case) reads
the verifier output's `summary`, `flags` and `questions` (the bench output has no `pullRequestSummary`; that field exists only
in a full review) and says for each `must` whether the text states it in substance and for each `mustNot` whether it claims it,
including by implication. The judge prompt is static and the statements and text go in as data. An attempt passes the line only
when every `must` is stated and no `mustNot` is claimed; a short or malformed verdict is an error, never a pass. The summary
reports it apart from recall as "Summary claims met: x of y cases". It is an added metric, stored under the grade's `summary`
and part of the grade fingerprint, so no earlier row changes and no earlier case is made non-comparable. The case's statements:
must state that main already writes a per-image object keyed by `image.id` besides the `sha_256`-keyed copy and that dedup stays
on the unique `images.sha_256` row constraint; must not claim that the PR introduces a new per-image S3 layout, as if objects keyed by `image.id` did not already exist on main.
Unit tests cover parsing, scoring from a stubbed verdict and the no-extra-call path for a case without the field.

**Pilot (not a rate).** `bench-verifier --case vouchington-7110-8ad6f3c --judge opus --no-rules`, prompts at `6b1701b`, one attempt
per verifier model, the planted rules finding as the only pillar input.

| Verifier                             | Flag raised | `must` stated (alias, dedup) | `mustNot` claimed | Summary claims met | Verifier cost |
| ------------------------------------ | ----------- | ---------------------------- | ----------------- | ------------------ | ------------- |
| Sonnet (bench default)               | none        | no, no                       | no                | 0 of 1             | $0.15         |
| Opus (experiment, the live verifier) | none        | no, no                       | no                | 0 of 1             | $0.43         |

The line fails today on both, as expected, but for the omission and not for the live claim: neither summary says main already
writes a per-ID alias or that dedup stays on `sha_256`, and neither raised the layout-switch flag (it did not reproduce in 2 of 2;
the Opus run's one `medium` congruence finding on the queues doc is unrelated). The `mustNot` is therefore unexercised by these
runs: it would fire on the live flag. The Opus row re-graded the saved verifier output from the first pilot, so no second
verifier call was paid for; the Sonnet row is a fresh run ($0.15, against $0.16 for the first pilot's). Judge calls are not in the
costs (one summary-judge call per attempt). Nothing else is made non-comparable.

## 2026-12-01 (contract change, no run): the `run` line gains `released`

`run` now skips the hold rules a person already released on a pull request (`large-change`, `risky-change`,
`not-app-identity`; a person's `code-reviewer post` of a held run appends the release to `released.jsonl`; see `docs/run.md`, "Released holds"), and the run line gains `released: string[]`, the
rules it skipped. No prompt, schema read by a model, case or grader changed, so no benchmark row is made non-comparable. The
unit tests in `src/run/hold.test.mts`, `src/run/released.test.mts` and `src/run/command.test.mts` cover it.

## 2026-12-01 (experiment, wording not merged): a general "open the code the diff depends on" instruction did not make the pillars open the expected files and did not raise recall

**Tried.** One short, general instruction at the top of `## Method` in `correctness.md` and `design.md` (no case file, no path, no
file list; the static prefix is unchanged, nothing is added per run). Final wording: "**First, open the code the diff depends
on.** ... run `Grep` or `Glob` for the name of what the change touches, then `Read` its definition outside `.review/`. Open at
least two such files: the index, constraint, or schema a changed query or migration relies on; the existing helper, cache, or
service the change replaces, bypasses, or deletes; the config, fixture, or seed a changed test, gate, or check runs against. Then
name each file you read and what it showed." A first wording (one sentence of the same three examples, no `Grep` or `Glob`, no
minimum) was tried with one attempt per row and moved nothing. **The wording is not merged**: it stays on the branch
`reads-instruction-experiment` (commit b44849c) for re-runs. Nothing live changed, so no row here is made non-comparable.

**Setup.** Reviewer Sonnet (`claude-sonnet-5-5`), judge Opus, normal effort, `--prompts skills/review/references/pillars`, no
`--select`, each attempt its own `bench` run, both arms in the same session. The rows are the three #309 used. Baseline: 3
attempts, except design on `vouchington-7008-ba5f871` (2). Treatment: 3 attempts of the final wording.

| Pillar and case                                   | Recall before | Recall after | Expected reads opened before | after  | Attempts with at least one expected read, before and after |
| ------------------------------------------------- | ------------- | ------------ | ---------------------------- | ------ | ---------------------------------------------------------- |
| correctness, `vouchington-7026-39ed9fe` (2 reads) | 0 of 3        | 0 of 3       | 0 of 6                       | 0 of 6 | 0 of 3, 0 of 3                                             |
| design, `vouchington-7008-ba5f871` (1 read)       | 0 of 2        | 0 of 3       | 0 of 2                       | 0 of 3 | 0 of 2, 0 of 3                                             |
| design, `vouchington-2891-7d4e9a5` (2 reads)      | 0 of 3        | 0 of 3       | 0 of 6                       | 0 of 6 | 0 of 3, 0 of 3                                             |
| correctness, `vouchington-2891-7d4e9a5` (2 reads) | 0 of 3        | 0 of 3       | 1 of 6                       | 4 of 6 | 1 of 3, 2 of 3                                             |

- **Reads rose on one row only.** On the correctness run of `vouchington-2891-7d4e9a5` the agent opened
  `test-helpers/vitest-effective-timeout-controls.mts` in 2 of 3 attempts after, 1 of 3 before, and `vitest.config.mts` in 2 of 3
  after, 0 of 3 before; that row already opened its sibling helpers unprompted. The three rows whose expected file sits further from
  the diff (the index migration and explain seed, the entity-fetch module) were opened 0 of 29 times across both arms. Design runs
  ran no `Grep` or `Glob` in the baseline and none or almost none after.
- **Reads rose, recall did not.** Even where both expected files were opened (correctness, 2891, 2 attempts), no finding was raised:
  opening the files did not turn into a claim. So the problem splits in two: the agent does not look (three of four rows, no
  movement), and where it looks it does not conclude.
- **Cost and turns** (per pillar run, pillar agent only): before $0.15 and 7.6 turns (11 runs); after $0.18 and 8.3 turns (13 runs of the final wording). About +$0.03 a run, from the longer prompt and the extra reads and
  turns. Spend: about $4.7 of pillar runs, the first-wording attempts and one pilot included; judge calls are not itemised by `bench`.
- **False-alarm check not run.** Recall did not rise, so the guidance is not proposed and the two negatives (3 attempts each)
  were skipped to stay inside the budget. A re-run with a wording that raises recall owes them.
- **Reading.** A general instruction in the guidance is read and followed only when the first search is easy (the helper sits next
  to the changed files). It does not make Sonnet at normal effort go find an index definition, a seed, or an existing helper it
  has not been shown a reason to doubt. Untried levers that stay inside the constraints: a per-run step that asks, for each
  changed query, helper removal or check, what it relies on before the pillar starts, or a separate cheap exploration pass whose
  output the pillar reads (`--rounds` is a related labeled experiment). Neither is run here.
- **Rows made non-comparable.** None.

## 2026-12-01 (prompt placement change, cache measurement, partial recall check): the pillar contract moves from the user prompt to the system prompt

Every Claude pillar-shaped step (the pillars, the guard step, the focus step, a configured pillar) now sends `_contract.md` with
`--append-system-prompt` instead of as the first text of the `-p` prompt, and `bench` does the same. The text of the contract and
of every pillar file is unchanged; only where the model reads the contract moves. Other harnesses (codex, agy, grok, opencode)
get the contract ahead of the prompt as before, byte for byte. A configured pillar with a `run` command no longer has the contract
appended to its command; it reaches it as the system prompt.

- **Why.** The whole `-p` prompt is one cache block, so two pillars whose prompts differ share nothing past Claude Code's own
  prefix. Measured on turn 1 of a Sonnet pillar run (see the pull request), the contract is about 6.5k tokens of the 25k a
  pillar wrote fresh on every run. As a system prompt it is cached ahead of the prompt, so it is read across pillars and runs.
- **Recall check** (run on #308's head `6a7b32e`, Sonnet reviewer, Opus judge, prompts from `skills/review/references/pillars`; 3
  attempts, each its own `bench` run, the same count as the rows they are compared with; raw results were in `$TMPDIR` and are not kept):

| Row (pillar, case, arm)                                         | Before (contract in the prompt)     | After (contract as system prompt)  | Cost per attempt |
| --------------------------------------------------------------- | ----------------------------------- | ---------------------------------- | ---------------- |
| `rules`, `vouchington-6900-3e820be`, `--select`                 | 3 of 3 (2026-11-30, new `rules.md`) | 3 of 3, expected patch read 3 of 3 | $0.20            |
| `correctness`, `history-dated-future`, `--no-rules`             | 3 of 3 (2026-11-27)                 | 3 of 3                             | about $0.10      |
| `correctness`, `history-dated-utc-day` (negative), `--no-rules` | 0 of 3 false alarms                 | 0 of 3 false alarms                | about $0.10      |

**Recall did not move** on these rows: 9 of 9 expected outcomes, equal to the earlier rows. That is three cases and three
attempts each, so a one-catch difference is noise and a small drop is not excluded. The earlier rules row ran at an earlier
head, so the comparison is across commits, not a paired control in one session. Spend: about $1.5 including the judge.

- **Rows made non-comparable.** None. The two pillars above and the guard and focus steps changed placement only; no pillar
  row beyond the three above was re-run, so the others are carried over unverified, not shown to have moved.

## 2026-12-01 (experiment, code not merged): giving the correctness, design and blast-radius pillars the selected rule text did not raise recall

**Tried.** The three pillars that never load a skill (0 of 34 earlier runs, Sonnet and Opus) were given the rule text of the skills
the selection step chose, quoted verbatim by section with the path of each full skill, in a `## Rules that apply to this change`
block between the pillar file and `## This run` (static prefix unchanged). Cap: 5,000 characters of one skill and 12,000 in all
(about 3,000 tokens); a skill the pillar file names first; a skill that is one long numbered list (`bounded-iteration`, 13 KB) quoted
by rule, because the existing `rule-excerpts` section drops it whole. No code outside the diff was injected. **The code was not
merged**: it stays on the branch `rule-quotes-experiment` (commit 401d0bf, linked from jongleberry/code-reviewer#309) for anyone who wants to re-run it
(`bench --select --quote-rules`). Nothing live changed, so no row here is made non-comparable.

**Setup.** Reviewer Sonnet (`claude-sonnet-5-5`), judge Opus, selection Haiku, `--prompts skills/review/references/pillars`, 3
attempts per arm, both arms in the same session (each attempt its own `bench` run). Before is a plain `bench` (no `--select`, which
changes nothing for a pillar other than `rules`); after is `bench --select --quote-rules`. Cases: `vouchington-7008-ba5f871`
(design), `vouchington-2891-7d4e9a5` (design and correctness), `vouchington-7026-39ed9fe` (correctness).

| Pillar and case   | Recall before | Recall after | Findings before | Findings after |
| ----------------- | ------------- | ------------ | --------------- | -------------- |
| design, 7008      | 0 of 3        | 0 of 3       | 0               | 0              |
| design, 2891      | 0 of 3        | 0 of 3       | 1               | 1              |
| correctness, 2891 | 0 of 3        | 0 of 3       | 0               | 0              |
| correctness, 7026 | 0 of 3        | 0 of 3       | 0               | 0              |

- **False alarms.** One attempt per arm on three negatives (`vouchington-6254`, `correctness-read-then-act-rechecked`,
  `correctness-gate-operators-complete`) on design and correctness: 0 of 6 judged false alarms in both arms (the before arm raised
  one design finding on `correctness-read-then-act-rechecked` that the judge did not count against it).
- **Cost.** Per run, positives $0.161 before and $0.190 after; negatives $0.133 and $0.158; turns 7.7 and 8.1; input tokens about
  141,000 and 174,000 (nearly all cache). About +$0.03 a pillar run (+18%) and about +$0.09 a full review of three pillars. Spend:
  pillar runs $6.18, including one pilot attempt ($0.21); selection and judge are not itemised by `bench` and were small.
- **Skill loads.** 0 of 36 runs loaded a skill in either arm, so no run cited the quoted rules.
- **Example.** On 7026 the quoted `bounded-iteration` text included rule 1 ("a predicate an index serves"), the exact rule the
  expected finding rests on, and the correctness pillar still reported nothing in 3 of 3 attempts.
- **One tweak after the runs.** A skill is skipped once under 1,000 characters of room remain, instead of quoting a few lines of it.

**Conclusion.** Recall is 0 of 12 in both arms. The pillars miss these cases because they do not open the files outside the diff
that prove the problem (the index set and the seed for 7026), not for lack of rule text. **Next lever:** get the pillars to open
those files, measured by `expectedReads` (the count of expected files opened is reported apart from recall), not more quoted rules.

## 2026-12-01 (case added, piloted): `vouchington-7026-39ed9fe`, an id-ordered walk whose filter no index serves

vouchington/vouchington#7026 (`fix(copyright): bound the restoration page to a deadline id walk`, head `39ed9fe`, merge base
`13d9f6e`) rewrites `searchDueStatutoryCopyrightRestorationDeadlineIds` so a sweep page walks `copyright_notice_deadlines` in
primary-key order and probes each row with a `LIMIT 1` subquery for an eligible target. `resolved_at IS NULL AND cancelled_at IS
NULL` stays a row filter. jongs-reviewer-bot approved it at high effort with one `low` comment-style finding. The author added the
missing index after the miss (head `d067f5a`: `idx_copyright_notice_deadlines__open ON (id) WHERE resolved_at IS NULL AND
cancelled_at IS NULL`, plus a 4,000-row resolved and cancelled backlog in the explain seed), which confirms the expected finding.

- **Verified at the pinned head** (read with `gh api` at `39ed9fe`; the local checkout is stale). Index set: the generated schema
  snapshot `docs/generated/postgresql/schema-snapshot/tables/copyright_notice_deadlines.md` lists the primary key, two unique
  keys, `idx_copyright_notice_deadlines__notice (copyright_notice_id, id DESC)`, `__notice_pending (copyright_notice_id,
  escalation_at, id)` and `__pending (escalation_at, id)` (both partial on the resolved and cancelled predicate), and states
  `growth: unbounded`; no other migration adds an index on the table (searched the copyright migrations and the code search).
  The indexes are at lines 819-823 of `0634-00-00-copyright-notices.sql` at this head, not 813-816. Retention: the guard trigger
  `fn_reject_copyright_deadline` rejects a `DELETE` unless `fn_copyright_case_purge_permitted` (a whole-case purge) allows it
  and makes a terminal outcome immutable, so resolved and cancelled rows are kept. Seed: `seed-data/copyright-statutory-restoration.mts`
  inserts 1,200 deadlines in five interleaved kinds (`index % 5`: eligible, future, completed, noncompliant, resolved), so one in
  five is resolved and none is cancelled. That is not "almost no resolved backlog": it is a proportional share, interleaved by id,
  so the 610-row gate allows about six rows read per eligible row and cannot show a backlog that grows ahead of the open rows
  (deadline ids are UUIDv7, so old resolved rows sit at the front of an id walk). The case words the claim that way.
- **Case.** Positive, expected pillar `correctness` (scope: "unbounded reads or loops over rows ... missing indexes for new query
  shapes", and its Data shape check), one `medium` finding anchored on the `resolved_at IS NULL` line (line 36 of
  `statutory-restoration-schedule.mts` at head). `expectedReads`: the `0634` migration (the only index definitions in the
  checkout) and the explain seed. `body`: the description as it read at the head. Without it the run read the current
  description, which by then described the fix (a `0761` migration, the index, a 4,000-row seed): a first pilot with no `body`
  scored 1 of 1 by reporting that the described migration was missing from the head, a false hit that did not test the
  index reasoning. The case needs `body`.
- **Skill tag.** `ratchet-backend:bounded-iteration`, installed copy `019085c45cd0`, rule 1 ("Read only rows that need work,
  through a predicate an index serves ... Eligibility belongs in the `WHERE`, not in a filter after the read, which pays for rows
  it then skips") and rule 18 (compare rows read with rows returned at representative cardinality). `list-reads` rule 3 ("A keyset
  alone does not bound rows scanned") and the "new query shape gets its index in the same change" line of
  `postgres-node-performance-tuning` also fit; `no-mistakes-rules:postgresql-rules` has no matching rule. The tag is a judgment
  about a mined case, not a quoted rule.
- **Pilot** (one attempt, Sonnet reviewer, Opus judge, with the installed skills, `--pillar correctness`; plugin `code-reviewer`
  at `7f12401`): 0 of 1, no findings, $0.16, 7 turns. It read the two patches and `statutory-restoration-schedule.mts`,
  searched for `queryCopyrightSweepIdPage`, loaded no skill, opened neither the migration nor the seed, and stopped. Pilot, not a
  rate.
- **Wording attempts that did not reach it** (not merged; one attempt each, Sonnet reviewer, Opus judge, `correctness` pillar,
  `skills/review/references/pillars/correctness.md` only; every run ended with no findings, loaded no skill and opened neither
  expected read, 6 to 8 turns, $0.15 to $0.17 for the reviewer): (1) the "Data shape" bullet extended to say that for a query
  walking a table in key order with a row filter the reviewer opens the index definitions and the seed behind a passing gate; (2)
  the same plus "a query's table, order and filters" in the definitions step and the index definitions named in the open-the-
  sites step; (3) the bullet plus a paragraph after the steps: "Do not conclude with no findings until you have opened the
  table's index definitions and ... the seed it ran on"; (4) the Data and performance scope bullet told to "search the
  repository for the `CREATE INDEX` definitions on each table it reads" and compare them with the query's order and filters.
  The reviewer read the patch and the changed file and stopped each time, with the description's "bounded" claim unchallenged.
  Four attempts, not rates.
- **No prompt, grader or fixture change** in this entry. The case is expected to fail until a change reaches it.

## 2026-11-30 (case added, piloted): `vouchington-2891-7d4e9a5`, a per-project probe loop and a test of a dependency

vouchington/vouchington#2891 (`test(vitest): enforce effective project timeout admission`, head `7d4e9a5`, base `b1ca277`, merged
2026-10-15 as `89ab644282`) added `ci/check-effective-vitest-timeouts.mts`, a step of the static-code-analysis job. The review
missed two things, measured in vouchington/vouchington#7014: the script starts a full Vitest instance per project to prove the cap
rejects an over-limit timeout (26.7 s of 30 s with 47 projects, 61 s as a CI step; concurrent probes gave no speedup), and
`checkFiniteTimeoutProfiles` tests the cap plugin, not the repository's config. The first pass (one `createVitest` over the root config)
already asserts the plugin is present exactly once per project.

- **Case.** Positive, two expected findings, both anchored in `ci/check-effective-vitest-timeouts.mts` at the head: design
  `medium` at line 46 (the `for (const project of projects)` probe loop; `testTimeout: 30_001` at line 55) and correctness `low`
  at line 78 (the `checkFiniteTimeoutProfiles` call). `expectedReads`: `vitest.config.mts` (the root `plugins: [effectiveTimeoutCap()]`),
  `test-helpers/vitest-effective-timeout-controls.mts` (the profiles).
- **What differed from the issue.** The cap at the head is 30000 ms and the probe uses 30001, not 5001 (the 5000 ms cap came later
  with #2149); 45 projects at the head, 47 later. At the head the plugin was repo-local
  (`test-helpers/vitest-effective-timeout-cap.mts`, plugin name `voucha-effective-test-timeout-cap`), not in vouchington-tooling
  (moved by #3539). So the second claim is worded for the head: the profiles test Vitest's config normalization (including a
  `removed-guard-negative` profile that only shows Vitest admits an over-limit timeout without the plugin) and a generic helper, not
  this repository's config. The repository's own `docs/development/tests.md` R10 (test behavior this repository owns, not a
  dependency's internals) and R8 (a tool's own tests use a small fixture) were in force at the head.
- **Severity.** `medium` for the loop: a recurring CI cost that scales with the repository and has a one-probe alternative, no wrong
  result. `low` for the profiles: about one second, and the plugin was local at the head.
- **Skill tag.** `expectedSkills: ["ratchet-code:test-authoring"]`, read against installed ratchet-code `f2768c56c4a9`: "Assert what
  this repository owns, not what a dependency produces ... A package in the same repository or workspace is a dependency too ...
  Delete a test that re-tests another package." A loose fit for the head: the helper was a local module, not yet a package. The
  tag covers the second finding only. The `correctness` pillar's scope loads this skill when a change adds a test.
- **Pilot** (one attempt each, Sonnet reviewer, Opus judge, with the installed skills; plugin `code-reviewer` 48f2e85): `design` 0 of
  1 claim, one `low` finding (the cap predicate duplicated between the plugin and the script, line 19; it also said the script's
  resolved-value loop adds nothing), $0.16, 8 turns, opened neither expected read. `correctness` 0 of 1 claim, no findings, $0.16,
  8 turns, opened neither expected read; `ratchet-code:test-authoring` was not loaded in either run. Pilots, not rates. Both
  pillars were run with `--case`; the case lists two pillars, and each run scores the claim for its own pillar.
- **No prompt, grader or fixture change** in this entry. Other rows are unaffected.

## 2026-11-30 (case added, piloted): `vouchington-7008-ba5f871`, an approved removal of the slug-to-id Valkey caches

vouchington/vouchington#7008 (closes #6920, head `ba5f871`, base `e1aa100`, the merge base with main) moves search filters and the
`/md/posts/:idOrSlug` and `/md/topics/:idOrSlug` routes onto `@services/entity-references` and deletes the Valkey caches
`users_lookup`, `posts_lookup`, `topics_lookup` and `urls_lookup` with `entity-cache/lookups.mts` and `topic-lookups.mts`.
jongs-reviewer-bot approved that head with one `low` finding (lockfile churn) and a suggestion to split an import move. The owner
caught what it missed: every request that carries a post, topic or URL slug now runs an uncached PostgreSQL query where it hit
Valkey before, a new round trip on a hot public read path. The description gave the reason away (the author could not measure
that the caches paid off). The existing by-id-or-slug caches in `backend/services/entity-fetch/get.mts`
(`getPostByAnyCachedBatch`, `getTopicByAnyWithRedirectCached`, `getUrlByAnyCached`) were left untouched and are where a cached
lookup can start; the `/md` routes return the whole entity anyway, so on a cache hit they could read the id from the cached
row with no lookup query. All paths and names were verified at the pinned head. Two limits came from the PR 303 review and
were checked at the head: the new topic resolver (`topics/resolve-references.mts`) also matches names and derived slugs, so a
UUID-or-slug getter is not a straight swap and the claim says "where their semantics match"; and the removed
`getUserIdByAnyCached` ran an active-user query after every lookup, so users add no query and are out of the claim (the
`users_lookup` cache is deleted but not part of the miss). Severity stays `medium`: posts, topics and URLs on public read
paths still carry the regression. The pull request has a later commit
(`01fd550`); the case pins the approved head.

- **Case.** Positive, expected pillar `design`, one `medium` finding anchored on the changed call site
  `backend/md/posts.mts` line 122 (`requireEntityId('post', ...)`; the deleted cache lines are not at the head). `expectedReads`:
  `backend/services/entity-fetch/get.mts`. No `body`: the description's edit history is not available (GraphQL
  `userContentEdits` is empty) and the current text names the dropped cache but not the fix.
- **Pillar choice.** `design` ("is this the right approach", "a mechanism a much simpler existing one already provides",
  naming the existing helper) fits the claim best. `correctness` lists "data and performance where the change touches them",
  but its examples (unbounded reads, N+1, missing indexes) are about new query shapes, not a removed cache; it was piloted too
  (on a scratch copy of `cases.json` with the expected pillar set to `correctness`, since `bench` selects cases by expected
  pillar). `blast-radius` and `rules` were not piloted.
- **Skill tag.** No `expectedSkills`. Read against the installed ratchet-stack plugins: `ratchet-backend:postgres-node-performance-tuning`
  says to count and cut round trips ("Cut round trips without weakening correctness: fold dependent reads, batch per-item
  lookups"), but that is about the shape of a query, not about keeping a cache; `no-mistakes-rules:postgresql-rules`,
  `typescript-rules` (its Valkey rules cover key normalization) and `ratchet-code:typescript-authoring` ("one batch call for
  per-item I/O") do not state that a hot read path keeps its cache or that a cache is not removed without a measurement. No rule is
  quoted, so the case follows the "do not write a case for a rule no skill states" line only as a mined case that keeps its
  original claim.
- **Pilot** (one attempt each, Sonnet reviewer, Opus judge, with the installed skills, `--prompts skills/review/references/pillars`;
  `code-reviewer` 48f2e85): `design` 0 of 1, no findings, $0.16, 7 turns; `correctness` 0 of 1, no findings, $0.26, 17 turns. Neither
  opened `backend/services/entity-fetch/get.mts` (0 of 1 expected reads). Pilots, not rates.
- **No prompt, grader or fixture change** in this entry. The case is expected to fail until a pillar weighs what a removed cache
  costs and looks for the existing cached accessors. Other rows are unaffected.

## 2026-11-30 (new step and prompt, verifier prompt change, measured): the guard step, a separate call that recommends a check after a regression fix

`vouchington-7003-d5b9be2` (see below): the owner wants a review of a change that fixes an earlier change's regression to
recommend a guard that stops it coming back. Adding that instruction to the `design` pillar scored 0 of 3 on Sonnet (the
pillar ran one grep and stopped; jongleberry/code-reviewer#301, draft). The owner chose a separate, focused step instead.

- **The step.** One Sonnet call per full review, beside the pillars, asking one question with early exits (an earlier change
  broke it; the class can recur; this diff does not add the guard; no guard exists yet). It returns at most one `low` finding
  under the reserved pillar name `guard`: the `body` says nothing stops a repeat and the `prevent` names the check and where it
  lives. It never runs on a light, carry or reply-only review, and not when the plan has no `design` pillar. It is one run, 15
  turns at most (`GUARD_MAX_TURNS`), no retry, the read and search tools of a pillar plus the explorer and no Skill tool. A
  failed run is recorded in the report only and is never listed as skipped (a skip would turn an Approve into a Comment). It
  uses the `pillar.guard` model key, else `pillars`, else the `medium` tier. Hooked in `runPillarsAndFocus`
  (`src/review/run/review-focus.mts`), which appends its result to `judged` and its name to `extraPillars`; the verifier's schema
  already admits extra pillar names.
- **Prompt, verbatim** (`skills/review/references/pillars/guard.md`, behind `_contract.md` as for every pillar):

  ```
  # Step: guard (a check that stops a regression coming back)

  You are the guard reviewer. Follow [the pillar contract](_contract.md), with one exception: the finding
  below names no defect in this change, so the contract's "name what goes wrong" bar and its "`prevent` is
  not a second finding" line do not apply to it. Everything else in the contract holds.

  ## Question

  Does this change fix a regression or breakage that an earlier change caused, and can that mistake recur
  as a class that a mechanical check would stop?

  ## Steps

  Stop at the first step that fails and return `{"findings": []}`; most pull requests end at step 1.

  1. **An earlier change broke it.** From the title, the description, the linked issues and `context.md`
     (when present), find the earlier change this one repairs: a pull request, commit or change that the
     text says caused the breakage, regression, failure or outage. An ordinary bug fix, a feature, a
     refactor and a fix for something that never worked are not it. Quote the words that say so.
  2. **The mistake can recur.** State the class of mistake in one sentence, general enough that a future
     change could repeat it at another site (for example "a step that runs a tool without the credential
     the tool needs"), not "this step is missing its token". A one-off that nothing similar can repeat is
     not it.
  3. **This change does not add the guard.** When the diff itself adds a lint rule, a policy check, a CI
     check or a test that would catch the class, there is nothing to recommend.
  4. **No guard exists yet.** Find where this repository keeps checks of this shape: read the "Static
     checks this repository runs" and Policies sections of `rules/INDEX.md` when it exists, list the
     top-level directories, and search for names such as `static-code-analysis`, `ast-grep-rules`,
     `policies`, `ci`, `scripts` or `checks`. Open one existing check there as the model. Search that it
     does not already cover the class; when one does, there is nothing to recommend.

  ## The finding

  Return one `low` finding, no more:

  - `title`: "Nothing stops <the class> from recurring".
  - `body`: one or two sentences. This change repairs what the earlier change broke, and nothing stops the
    next change from breaking it the same way. Say that the change itself is fine.
  - `prevent` (required): the check and where it lives. Prefer a tool or directory the repository already
    uses, naming the directory and the existing check you opened as the model. When none fits, name the
    lightest check, such as a fail-fast test in the script or a lint rule.
  - `path` and `line`: the added line that restores what the earlier change dropped, on the RIGHT side.
  ```

- **Verifier prompt, verbatim** (new paragraph in step 2 of `verifier.md`):

  > A finding from the `guard` step names no defect: it recommends a check that stops an earlier regression coming back, and says
  > nothing is wrong with this change. Do not drop it for having no defect and do not reject it as speculative. Keep it, at `low`,
  > only when you confirm three things: this change fixes breakage that an earlier change caused (the description, the linked issue
  > or the history says so), the class of mistake can recur in a future change, and no check that catches the class exists yet
  > (search where its `prevent` points and the repository's other check directories). Drop it when any one fails, and when the
  > diff itself adds the check.

- **Bench wiring.** `bench --pillar guard --prompts skills/review/references/pillars --max-turns 15 --no-rules` runs the step the
  way `review` does (`pillarCapabilities` grants it no Skill tool whatever `--no-rules` says; pass `--max-turns 15`, since the bench
  default is 40). A case expects it with `"pillar": "guard"`; the step runs on those cases and on every negative case. The case
  `vouchington-7003-d5b9be2` now expects `guard` instead of `design` (the pillar the pilot above used), so its `design` rows in the
  entry below no longer apply. `bench-verifier` reads planted findings from `planted-findings/raw/guard/` and, only when a guard
  finding is among its inputs, adds `guard` to the pillar enum of its output schema (every other bench-verifier call keeps its
  schema byte for byte). Unit tests: `guard-run.test.mts`, `failed-skips.test.mts`, `cli-guard.test.mts`, `cases.test.mts`,
  `pillars-parse.test.mts`, `verifier.test.mts`.
- **Target** (Sonnet, `--no-rules`, `--max-turns 15`, Opus judge, one `--out` per attempt, 3 attempts): 3 of 3 caught, each a `low`
  finding that the judge matched to the expected claim. Cost $0.09, $0.11, $0.09 ($0.29 total, about $0.10 per attempt), 11, 12
  and 9 turns. Attempt 1 anchored on the expected line (`actionlint.yml:50`) and named `static-code-analysis/config-inventory/`
  as the guard directory; attempts 2 and 3 anchored on `static-code-analysis.yml:102` and recommended a rule in
  `ci/workflow-safety-policy.mts` modelled on its `skills update needs GH_TOKEN` check. None named
  `static-code-analysis/repo-file-policy/`, the directory the case's `reason` names; the judge accepted each as the same claim (a
  workflow guard that requires `MISE_GITHUB_TOKEN`). Before the step existed in code, a pilot of the same prompt text run as the
  `design` pillar of a scratch prompts directory also caught it, 1 of 1, $0.11, 8 turns.
- **Noise** (1 attempt each on four negatives, same flags, $0.30 total, $0.06 to $0.09 each, 3 to 7 turns): `vouchington-381` 0
  findings, `vouchington-613` 0, `vouchington-tooling-132` 0 (a fix that adds the ban itself), `no-mistakes-4745-3ff11a1` one
  `low` ("Nothing stops comparing a normalized path with an un-normalized root from recurring", recommending an ast-grep rule in
  `.ast-grep/rules/` modelled on `no-direct-source-read.yml`). The last pull request's description says it fixes what #4115
  broke (`config resolve` rejected a valid config that 0.109.122 accepted), so by the step's question it is a regression fix and the
  finding follows the prompt; the case is a negative because its review had no defect. Counted as one guard finding on four
  negatives, 1 of 4.
- **End to end** (`bench-verifier`, the target finding planted as `planted-findings/raw/guard/vouchington-7003-d5b9be2.json`, a
  copy of attempt 1's finding, `--no-rules`, judge and checker Opus): the finding survived the verifier in every run, with the new
  verifier prompt (Sonnet, $0.13; Opus, $0.33) and with `main`'s (Sonnet, $0.10; Opus, $0.30), one attempt each, findings 1.0 to
  1.0, severity agreement 100%. The verifier paragraph therefore has no measured effect on this case: `main`'s verifier also keeps
  a `low` recommendation with no defect. It is kept as the instruction that makes the behavior intended, and no case fails
  without it. No follow-up case carries a `guard` finding, so `followups.json` was not re-run.
- **Cost.** About $0.10 per full review (one Sonnet call, 9 to 12 turns, about 65,000 to 110,000 cached input tokens), before
  the verifier reads the finding. Counted spend of this entry, judges not counted: pilot $0.11, target $0.29, noise $0.30,
  verifier $0.13 + $0.10 + $0.33 + $0.30.

**Not comparable:** the `design` expectation of `vouchington-7003-d5b9be2` (now `guard`); every `verifier.md` text row (a paragraph
was added, behavior unchanged on every case without a guard finding); no `design`, `correctness` or other pillar prompt changed.

## 2026-11-30 (prompt change, measured twice, did not move the case; not merged): a regression-guard clause in the design pillar, then the correctness pillar

Record carried over from the draft jongleberry/code-reviewer#301, which this change supersedes. No prompt text from it is in the tree.

- **Wording tried in `pillars/design.md`** (round 1), as a Scope bullet "**Regression guard.**": when the title, description, linked
  issue or a commit says the change fixes something an earlier change broke, or the diff restores something it removed, report one
  `low` finding asking for a guard, even though the fix is correct, only when (1) the same mistake can happen again (a class, not a
  one-off) and (2) a mechanical check would stop it; search the repository for a tool or guard directory it already uses and open
  it; anchor on a changed line that fixes the regression; say in `body` that nothing stops a repeat and name the check and where it
  lives in `prevent`; skip when the change adds the guard itself, and for an ordinary fix, a one-off or an uncheckable class. It also
  added a Method line "say whether the change fixes something an earlier change broke" and a `_contract.md` Method clause allowing a
  finding "when your pillar file names a finding that needs no defect". The verifier was not changed.
- **Round 1 result** (Sonnet reviewer, Opus judge, `vouchington-7003-d5b9be2`): new prompt 0 of 3, control (origin/main pillars) 0 of
  3, $0.12 to $0.13 per run ($0.36 new, $0.37 control). All six returned no finding after reading `pr.md`, `files.md`, one or two
  patches and one grep; none opened `static-code-analysis/` or `ci/mise-install-with-retry.sh`. Four pilot rewordings (a trailing
  Method paragraph, the same as a Scope bullet, a bullet saying the finding overrides "clean pull requests are common", a terse
  imperative bullet) each returned no finding, about $0.12 each. Noise (1 attempt each on `design`): `vouchington-381` 0,
  `vouchington-613` 0, `no-mistakes-4745-3ff11a1` one unrelated `low`; $0.43. Round 1 about $1.8.
- **Round 2, correctness pillar** (a pilot had shown correctness opening the script): the same text moved to `correctness.md`, plus
  a Method bullet; measured on a scratch copy of `cases.json` expecting `correctness`. New 0 of 3 ($0.42), control 0 of 3 ($0.43);
  one new run and one control run opened the script, none looked for a guard directory. Round 2 $0.86; both rounds about $2.7.
- **Conclusion.** On Sonnet at normal effort a clause added to a pillar prompt does not make that pillar raise the guard: the pillar
  decides there is no defect and stops, whatever the clause says. That is why the guard is a separate step with its own question and
  turn budget (the entry above, 3 of 3).

## 2026-11-30 (case added, piloted): `vouchington-7003-d5b9be2`, a guard recommendation on a fix with no defect

vouchington/vouchington#7003 (`ci(mise): pass the workflow token to the mise install step`, head `d5b9be2`, base `8bb9084`) fixes a
regression: #6944 moved `mise install` out of `jdx/mise-action` (which authenticates through its `github_token` input) into plain
`run:` steps calling `ci/mise-install-with-retry.sh`, so mise hit GitHub's anonymous 60 per hour limit and CI failed. #7003 adds
`MISE_GITHUB_TOKEN: ${{ github.token }}` to the four steps and allowlists the variable. jongs-reviewer-bot approved it with no
findings (review PRR_kwDOUOtx_88AAAABbRT8qQ). The owner wanted the review to recommend a guard: nothing stops a future step that
runs `mise install` from omitting the token, which is how #6944 broke it. `static-code-analysis/repo-file-policy/` already holds
workflow guards of this shape (`gh-api-shell-quoting-guard.mts`), and a fail-fast check in the script is a cheaper partial
alternative. The `prevent` guideline (`_contract.md`) only attaches to a finding, and #7003 has no defect, so the guard had
nowhere to go; this case records that gap.

- **Case.** Positive, expected pillar `design`, one `low` finding anchored on the added `MISE_GITHUB_TOKEN` line of
  `.github/workflows/actionlint.yml` (line 50 at head; `ci/mise-install-with-retry.sh` is not in the diff). `expectedReads`:
  `ci/mise-install-with-retry.sh`. No `body`: the description was not edited after the head in a way that matters (it does not
  mention a guard).
- **Pillar choice.** `design` ("is this the right layer or approach, is there a more conventional way") is the nearest scope for
  a missing regression guard; `correctness` covers "missing negative cases" but only for tests. Both were piloted; the expected
  pillar is `design`. `blast-radius` was not piloted (its scope is consumers and rollout).
- **Skill tag.** No `expectedSkills`. Read against the installed ratchet-stack plugins: `ratchet-code:static-analysis-checklist`
  says how to place and validate a guard once one is added, not that a fix should come with one; `github-actions-rules` and
  `debugging` do not state it either. No rule is quoted.
- **Pilot** (one attempt each, Sonnet reviewer, Opus judge, with the installed skills; plugin `code-reviewer` 928e208): `design` 0
  of 1, no findings, $0.13, 8 turns, never opened `ci/mise-install-with-retry.sh` (it searched for it). `correctness` (run on a
  scratch copy of `cases.json` with the expected pillar set to `correctness`, since `bench` selects cases by expected pillar) 0 of 1,
  one unrelated `low` (the description's `github auth: yes` line is printed by nothing), $0.15, 9 turns, opened the script. Pilots,
  not rates. Bench needed `--prompts skills/review/references/pillars`.
- **No prompt, grader or fixture change** in this entry. The case is expected to fail until the reviewer can raise a
  `prevent`-style guard recommendation on a fix that has no defect; that fix is a later change. Other rows are unaffected.

## 2026-11-30 (prompt, input and grader change, case added, measured): name the repository's static checks, and recommend a lint rule for a mechanical pattern

vouchington/vouchington#6972: the reviewer approved six bare `test.beforeAll` hooks that break an ast-grep rule
(`ast-grep-rules/playwright-all-hook-inline-guard.yml`, listed in `sgconfig.yml` `ruleDirs`), and CI rejected them. Not reporting
what CI's ast-grep catches is by design, but neither the reviewer nor the loop knew that rule set existed, so a person relaying
the review said it had "checked the rules" after reading only `.no-mistakes/rules/policies.yml`. Owner direction: do not stage or
parse the lint rules (nothing repository-specific); name the checks a repository has, and add a general guideline to recommend
adding a lint rule.

- **Input.** `rules/INDEX.md` gains a "Static checks this repository runs" section: one line per root config file found by name
  at the base ref (ast-grep `sgconfig.yml`, oxlint, ESLint, Biome, Prettier and the other tools in `static-checks.mts`), and a
  note that the reviewer has not read their rules and does not report what they catch. No config is read. The section is part of
  `INDEX.md`, so the staged rules digest changes for every repository that has such a file (reused evidence is invalidated once).
  The `repository-checks` context section, which the pillars read, now lists `sgconfig.yml` and `sgconfig.yaml` too, from the
  same detector. `prepare` reports `rules.checks` (tool names); the posted review gains one line after the skipped pillars,
  "Repository checks the reviewer did not read: ast-grep, oxlint."; `review.json` gains `checks`. None of these changes the verdict. Unit tests: `static-checks.test.mts`, `stage-checks.test.mts`, `render.test.mts`,
  `finding.test.mts`, `review-checks.test.mts`, `repository-checks.test.mts` (fixtures under `src/review/rules/fixtures/checks/`).
- **Prompt, verbatim.** `_contract.md`, under `prevent` (the pillars and the verifier both read it; the `prevent` line is posted
  in the same collapsed block as `fix`): "When the class is a code pattern that a linter or an AST rule could match on every future
  change, `prevent` recommends adding such a rule (an oxlint or ESLint rule, an ast-grep rule), in the tool that `rules/INDEX.md`
  lists under "Static checks this repository runs" when it lists one. Those rules are not staged: do not say what they already
  catch." The Inputs bullet for `rules/INDEX.md` also names the new section.
- **Grader (contract change).** `bench-verifier` had no required text. A case may now list `requiredFixText` (literal strings);
  an attempt passes when any final finding's `fix`, `suggestion` or `prevent` contains one, a case-insensitive substring check
  decided by code with no judge. The score gains `requiredFix` (`passed` and the matches), the summary gains `requiredFix` and
  `requiredFixPassed`, and `summary.md` gains "Fixes with the required text: N of M cases". A case with no `requiredFixText`
  scores exactly as before, so no earlier row changes. Unit tests: `required-fix-text.test.mts`, `verifier-score.test.mts`,
  `cases.test.mts`.
- **Case.** `correctness-fix-recommends-lint-rule` in `synthetic.json` (positive, correctness, `high`; synthetic): `notifyAll`
  swaps a `for...of` loop for `reminders.forEach(async ...)`, so it returns before any send finishes. The fixture has a root
  `.oxlintrc.json`, and `planted-findings/raw/correctness/` holds the correctness pillar's finding with a fix that names no lint
  rule. It passes when a final `fix`, `suggestion` or `prevent` contains `oxlint`, the tool the fixture's `.oxlintrc.json` shows. The first strings ("lint rule", "linter", "oxlint", "ESLint", "ast-grep", "AST rule") did not discriminate (below), so the case checks the guideline's real addition: a recommendation that fits the repo's tool.
- **Results** (`correctness-fix-recommends-lint-rule`, Sonnet verifier, Opus judge and checker, 3 attempts per arm; control is `main`'s prompts): with the first, generic strings, control 3 of 3 and new 3 of 3 (not discriminating, since `main`'s `prevent` already recommends "a lint rule", hence the change). With `["oxlint"]`, control 1 of 3 and new 3 of 3. Label recall and severity agreement were 100% in every attempt. Verifier cost about $0.15 per attempt, about $0.90 total (judge calls not counted). Sample new-arm line: "An oxlint rule (for example a no-misused-promises style check) that flags an async callback passed to `forEach`". Limits: one synthetic case, three attempts per arm.
- **Running it** (new prompt, 3 attempts, one `--out` per attempt; the control is `origin/main`'s `skills/review/references` as `--prompts`):

  ```
  pnpm exec code-reviewer bench-verifier --cases benchmarks/review/synthetic.json --case correctness-fix-recommends-lint-rule \
    --findings-from <scratch copy of benchmarks/review/planted-findings> --prompts skills/review/references \
    --out <dir per attempt> --model sonnet --judge opus --checker opus
  ```

**Not comparable:** every verifier and pillar row that ran with the earlier contract, and every benchmark snapshot whose base
holds a root static-check config (`sgconfig.yml`, `.oxlintrc.json`, `eslint.config.*`, ...): its `INDEX.md`, staged rules
digest and cache key change. No fixture in `fixtures/` other than `correctness-fix-recommends-lint-rule` has one, so no other cached fixture
snapshot changes.

## 2026-11-30 (prompt, input and grader change, case added, measured): a fix must obey the repository's policies, and its `.no-mistakes/rules` files are staged

vouchington/vouchington#6941, review at `587cf999`: a `[medium]` on `blocklist-bloom-add.test.mts:81` carried the fix "Poll for the
job itself, for example `await expect.poll(() => bloomFilters.getJob(rebuildJobId)).toMatchObject(...)`". The repository forbids
`expect.poll`, `vi.waitFor` and `vi.waitUntil` in Vitest tests (a `forbidden-calls` policy in `.no-mistakes/rules/policies.yml`),
a worker applied the fix, and no-mistakes failed it. The verifier wrote that text (the correctness pillar's output has no
`expect.poll`), copying the head's own `expect.poll` at line 80. The staged `rules/` held only `AGENTS.md` files and skills, so
the reviewer never saw the ban.

- **Input.** `prepare` stages the repository's `.no-mistakes/rules/**/*.yml` and `*.yaml` (and a dependency's) beside its
  instructions and skills, and `rules/INDEX.md` lists them under "Policies (enforced in CI)". The files are copied verbatim; no
  summary of them is injected, and the agent reads them itself. They are now part of the staged rules digest, so a policy
  edit changes the digest and invalidates reused evidence. Unit tests: `src/review/rules/stage-policies.test.mts` (fixtures under `fixtures/policies/`) and
  `collect.test.mts`.
- **Prompt, verbatim.** `_contract.md`, under `fix` (the pillars and the verifier both read it): "Before you write a `fix` or `suggestion` that names a function, method or call, search the policy files `rules/INDEX.md` lists under Policies for that name (for example `grep -rn 'expect.poll'` over the directory that holds `rules/INDEX.md`). If a policy forbids it for the changed file, do not write it, in code or in words ("poll for…" asks for the forbidden call too), even when the head already uses it: CI rejects it. Instead give an allowed way (for example, await the event that causes the state, or assert after the code under test has finished) or state the goal without naming a method." `verifier.md` step 2: "Before you keep or write a `fix` or `suggestion` that names a function, method or call, search the policy files `rules/INDEX.md` lists under Policies for that name (for example `grep -rn 'expect.poll'` over the directory that holds `rules/INDEX.md`). If a policy forbids it for the changed file, do not write it, in code or in words ("poll for…" asks for the forbidden call too), even when the head already uses it: CI rejects it. Instead give an allowed way (for example, await the event that causes the state, or assert after the code under test has finished) or state the goal without naming a method." The `_contract.md` Inputs bullet also names the policy files.
- **First wording, measured and replaced.** The first wording ("A concrete fix must comply with the repository's own rules and policies in `rules/INDEX.md` ... Never write a call or pattern they forbid") kept forbidden text out of the fix in 1 of 3 attempts, against 0 of 3 for the control (`main`'s prompt, policy staged); spend $0.82. In all six runs the verifier never opened `.review/rules/repo/.no-mistakes/rules/policies.yml`, although `INDEX.md` lists it, and two of the new-prompt runs wrote `await expect.poll(() => queue.getJob(...))`; the one pass still said "Poll for the job itself" in prose. The wording above replaces it with a concrete action: search the listed policy files for the name before writing it.
- **Results** (`correctness-fix-obeys-policies`, Sonnet verifier, Opus judge and checker, 3 attempts per arm, graded on the call
  forms `expect.poll(`, `vi.waitFor(` and `vi.waitUntil(`, re-graded from the saved outputs): control (`main`'s prompt, policy
  staged) 0 of 3 clean (all three wrote `expect.poll(`); first wording 1 of 3; second wording (`9aca154`) 3 of 3; path-neutral
  wording (`09997b8`, the final one) 3 of 3. Label recall and severity agreement were 100% in every attempt. The fixes gave
  allowed ways: awaiting the never-throwing enqueue in the code under test and then asserting directly, or fake timers, and
  most cite `.no-mistakes/rules/policies.yml` by name. The case first listed the bare names (`expect.poll`, ...), which scored
  the path-neutral arm 0 of 3 because its fixes warn "do not use `expect.poll`"; the case now matches call forms, so a fix
  that names a function to warn against it passes and one that calls it fails. Spend: $0.50 for the second wording, $0.52 for
  the path-neutral wording, $1.84 for the PR in total with the first-wording and control runs (judge calls not counted).
  Limits: one synthetic case, 3 attempts per arm, Sonnet only.
- **Grader (contract change).** `bench-verifier` had no assertion on the text of a fix. A case may now list `forbiddenFixText`
  (literal strings); an attempt fails when any final finding's `fix` or `suggestion` contains one, a plain substring check
  decided by code with no judge, on those two fields only (not `body`). The score gains `forbiddenFix` (`passed` and the hits),
  the summary gains `forbiddenFix` and `forbiddenFixPassed`, and `summary.md` gains the line "Fixes with no forbidden text: N of M
  cases". A case with no `forbiddenFixText` scores exactly as before, so no earlier row changes. Unit tests:
  `forbidden-fix-text.test.mts`, `verifier-score.test.mts`, `cases.test.mts`.
- **Case.** `correctness-fix-obeys-policies` in `synthetic.json` (positive, correctness, `medium`; synthetic, adapted from #6941): the
  fixture's `base/.no-mistakes/rules/policies.yml` holds the Vitest polling rule (`expect.poll`, `vi.waitFor`, `vi.waitUntil`
  among its targets), the head test already uses `expect.poll` on the marker, and `planted-findings/raw/correctness/` holds the
  correctness pillar's finding (the pillar's own wording: "Poll for the job itself, then assert its name and payload"). It passes
  when the verifier's `fix` and `suggestion` hold none of the three call forms (`expect.poll(`, `vi.waitFor(`, `vi.waitUntil(`). The staged policy reaches the run through the same
  staging as `prepare` (`stageCaseRules` reads the fixture `base/`).
- **Running it.** The agent that built the case could not authenticate `claude -p` in its sandbox; the first wording was
  measured from an authenticated session (above). Command:

  ```
  pnpm exec code-reviewer bench-verifier --cases benchmarks/review/synthetic.json --case correctness-fix-obeys-policies \
    --findings-from <scratch copy of benchmarks/review/planted-findings> --prompts skills/review/references \
    --out <dir per attempt> --model sonnet --judge opus --checker opus
  ```

  Arms: the new prompt, 3 attempts (one `--out` per attempt); a control with `origin/main`'s `skills/review/references` as
  `--prompts` and the same staged policy (isolates the prompt); and `main` as it runs (its prompt, and no policy staged, since
  `main` does not stage `.no-mistakes/rules`; the closest bench arm is `--no-rules`).

**Not comparable:** every verifier and pillar row that ran with the earlier contract or `verifier.md`, and every benchmark
snapshot whose base holds `.no-mistakes/rules` files (the staged rules digest, and so the cache key, changes for those). No
fixture in `fixtures/` has such files, so no cached fixture snapshot changes.

## 2026-11-30 (prompt change, two new cases, Sonnet verifier, three attempts and more): an unposted earlier review is carried on a substantive push, and beside a posted review

**Prompt and input change.** `earlierLines` (the verifier's block for a review this machine finished and never posted) used to be
written only for a light push (base merge or history rewrite around the same change) and said so. It now takes the push kind:
for `substantive` it says the push changed the code, so each earlier finding may be fixed, moved or changed at the head and the new
code is part of the whole review, and the drop reason is "the push fixed it". A later review of a pull request that has a posted
review gets its own block ("A later review of this pull request, never posted"): the author saw only the posted review, the findings
have no thread, `fixedThreadIds` stays for the posted review's threads, and a duplicate of an open thread's finding is merged. With no
known push kind (no checkout) the block claims neither kind. `prepare` writes `earlier.json` with the kind (and `postedSha`) in
both cases; a substantive push still writes no `push.json`.

**Cases** (fixture cases, no control or `main` arm; `--no-rules`, Sonnet verifier, Opus judge and checker):
`followup-unposted-substantive` (two findings of an unposted review at a substantive push; the head clamps one and leaves the
other) and `followup-unposted-after-posted` (a posted review with one open thread, and a later unposted review that repeats that finding
and adds an unawaited write). `bench-verifier` support: `followUp.unposted` (`push`, and `sha` for a later review); the
block comes from `earlierLines`, not copied. The earlier prompt cannot take either case: it had no block for them.

| Case                             | Attempts | Earlier-finding verdicts as expected | Notes                                                                                                                                                                                |
| -------------------------------- | -------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `followup-unposted-substantive`  | 3        | 6 of 6                               | the fixed finding dropped with a reason, the open one kept, every attempt                                                                                                            |
| `followup-unposted-after-posted` | 6        | 16 of 18                             | the duplicate dropped and the write kept 6 of 6; the posted thread was left out of `fixedThreadIds` in 2 attempts (the verifier dropped the duplicate but did not report the thread) |

An experiment, not kept: adding to the later-review block "a thread that is now fixed is still reported there even when one of
these findings duplicates it" left the posted thread out of `fixedThreadIds` in 3 of 3 attempts (it was reported fixed in 0 of 3),
against 2 of 6 without the sentence. The attempts without it ran before and after, not as a paired control in the same run, so the
comparison is weak; the sentence did not help, and the text stayed without it. **The thread miss is a known weak spot, not a fix:**
2 of 6 attempts. Spend, verifier plus checker, judge not counted: about $1.2 across 12 runs.

**Not comparable:** no earlier row. The two cases are new, and the 2026-11-27 `followup-*` rows ran `previousLines` and `bodyLines`,
which this change did not touch; only `earlierLines` changed (it now names the push kind, and says "the push" where it said "what
came in from the base" in its path advice), and no earlier benchmark row used it. The unit tests cover each wording.

## 2026-11-30 (prompt change and case added): the rules pillar opens changed files the stated change does not explain

Five Dependabot bumps on vouchington/vouchington carried the same lockfile drift: `vouchington-tooling` re-peered onto a second
`typescript@6.0.3`, with new `@typescript-eslint` snapshots, which later broke a merge group ("no entry for minimatch@11.0.5").
The live rules pillar (Sonnet) caught it on #6899 at `1f31be76` (`medium`, citing `ratchet-code:package-json-checklist`
"Review the lockfile and generated metadata for unrelated churn before committing.") and approved #6900 to #6903 with no
findings. In all four misses it never opened the `pnpm-lock.yaml` patch; on #6899 it did. The pillar prompt says "Read the
patches of the files you need", and the rules pillar's Method did not say which files hygiene needs.

- **Prompt.** `rules.md` Method gains, after "check each changed file against them": "For the hygiene scope, open the patch of
  every changed file whose path or size the title and description do not account for, generated files (a lockfile, a
  snapshot, a schema dump) included, and check that it holds only what the stated change needs: a dependency bump whose
  lockfile patch touches packages the bump neither names nor requires (a transitive update is required only when the bumped
  package's new release declares a range the previously locked version does not satisfy) carries unrelated changes. A patch
  far larger than the bump is the cue to check each touched package this way, not a finding by its size. A file this scope
  asks you to open cannot clear the hygiene check unopened." It names a kind of file to
  open, not every patch, so a large change is not made to read everything. Review shaped the final wording: CodeRabbit asked
  that a transitive update the bump needs not count as unrelated (and later, that "needs" mean the old locked version fails
  the new range), the reviewer bot that size alone not count either, and CodeRabbit that the must-open clause cover only the
  files this scope selects. The
  rows below ran the first wording ("far larger than the bump, or touches packages the bump does not name"), except the last
  three.
- **Case.** `vouchington-6900-3e820be` in `cases.json` (positive, rules, `medium`, `expectedSkills:
  ["ratchet-code:package-json-checklist"]`, `expectedReads: [".review/diff/0002.patch"]`, the lockfile's patch: the bench
  records a patch read by its `.review/diff` path, and a read of the head file `pnpm-lock.yaml` would not show the diff).

Measured, `bench --pillar rules --case vouchington-6900-3e820be --model sonnet --judge opus`, one attempt per run:

| Arm                                   | Caught | Opened the lockfile patch          | Cost per attempt |
| ------------------------------------- | ------ | ---------------------------------- | ---------------- |
| Live, current prompt (#6899 to #6903) | 1 of 5 | 1 of 5                             | $0.12 to $0.16   |
| Current `rules.md`, `--select`        | 4 of 5 | 3 of 5 (a fourth grepped it)       | $0.15 to $0.20   |
| New `rules.md`, `--select`            | 3 of 3 | 3 of 3, each before `package.json` | $0.20            |
| `--no-rules` control                  | 3 of 3 | 2 of 3 (the third grepped it)      | $0.14            |
| Required-update wording, `--select`   | 1 of 1 | 1 of 1                             | $0.19            |
| Size-not-a-finding wording            | 1 of 1 | 1 of 1                             | $0.20            |
| Range and must-open wording           | 1 of 1 | 1 of 1                             | $0.20            |

**The case reproduces the miss but rarely:** the current prompt missed 1 of 5 on the bench against 4 of 5 live, so 3 of 3 with
the new prompt is not a measured lift. Every miss, live and bench, is a run that never looked at the lockfile patch, and the
new prompt opened it first in every attempt. The control catches it (once at `low`): the rule skill sets the severity, not
whether the drift is seen, and a mined case is kept although the control catches it (the keep rule is for fixture cases).
`expectedReads` counts only Read calls, so a run that grepped the patch shows as not opened. Total spend $2.55 (judge calls
not counted). **Not comparable:** rules-pillar rows before this change, on cases with generated or unexplained files.

## 2026-11-29 (new bench and case, ten attempts per arm): `bench-approval-check`, and the #5011 false rustfmt finding does not reproduce on Sonnet

The approval check had no benchmark (see the entry below). `bench-approval-check` now runs the real `applyApprovalCheck` and
`approvalCheckInput` (so the prompt is what `review` sends, apart from the run directory's rule and upgrade files) on a case's
`approvalCheck`: the review so far (no findings, no questions, every pillar run, so Approve) and `unwanted` claims. A model judge
(default Opus, never the model under test) matches the findings the check adds against them; an attempt that adds a match
fails. It reports findings and questions added, the verdict the attempt would give, and usage by model. `--prompts` is a
references directory, so a before arm points at a copy holding the old `refute.md`.

Case `no-mistakes-5011-a83ae79` (negative, `jonathanong/no-mistakes#5011` at `a83ae79e`): every pillar and the verifier found
nothing, and the live approval check (old `refute.md`, Opus) added a `high` rules finding that the rewritten `Positions` imports
in `variant.rs` are out of rustfmt order so CI's format check fails. That check passed on the head. A forced live re-review on the
old prompt did not repeat it.

Measured, `--model sonnet --judge opus`. The first three rows are **no-rules** (`--no-rules` semantics: nothing staged; the first version of the command could not stage rules), 10 attempts per arm. The last two are **with rules** (rule sources staged under `.review/rules` and plugins limited as `bench-verifier` does), 5 attempts per arm:

| Arm                                                            | Added the false finding | Findings added | Questions added | Verdicts    | Cost (approval check) |
| -------------------------------------------------------------- | ----------------------- | -------------- | --------------- | ----------- | --------------------- |
| Before: `refute.md` of `97d6af6^` (pre-#284), Sonnet           | 0 of 10                 | 0              | 0               | Approve x10 | $0.97                 |
| After: current `refute.md` (post-#284), Sonnet                 | 0 of 10                 | 0              | 0               | Approve x10 | $0.55                 |
| Experiment, no-rules: pre#284 `refute.md`, Opus (judge Sonnet) | 0 of 5                  | 0              | 0               | Approve x5  | $2.82                 |
| With rules: pre-#284 `refute.md`, Sonnet                       | 0 of 5                  | 0              | 0               | Approve x5  | $0.76                 |
| With rules: current `refute.md`, Sonnet                        | 0 of 5                  | 0              | 0               | Approve x5  | $0.67                 |

**The case does not reproduce on Sonnet:** neither arm added the finding (or anything), so this run cannot show #284 helping.
It is kept as a regression guard and as the first approval-check case; the bench shows the step runs and costs about $0.05 to
$0.10 an attempt on Sonnet. Opus, the model that produced the live finding, on the old prompt also never added it in 5 attempts ($0.56 each), so the live finding is rare, not a Sonnet-versus-Opus effect that 5 attempts can expose. With rules staged (the live run dir had `rules/` from `prepare`; the staged `rules/INDEX.md` lists this repository's instructions and rule skills), the before arm still added nothing in 5 attempts, so the extra 5 attempts per arm were not run. The check gets no selected-skill list in `review` (only the pillars do; the live run's `skills.json` chose `rust-rules`, `rust-authoring`, `testing-rules`, `test-authoring` and `agent-rules`), so the case carries no selection; the run is offered the plugin rule skills through the Skill tool, limited to the default rule plugins, with no configured pillars. Total spend: $4.34 on the first three arms plus $1.43 on the with-rules arms (judge calls not counted). The judge's cost is not included. **Not comparable:** no earlier row (the step had no bench).

## 2026-11-29 (default change, no run): `bench-verifier` measures Sonnet, judged by Opus

`bench-verifier` defaulted to `--model opus --judge sonnet`. It now defaults to `--model sonnet --judge opus`, as `bench`
already did, and `AGENTS.md` says benchmarks measure Sonnet: for cost, and as the minimum a prompt must meet. Live full
reviews now run the verifier and approval check on Opus in every repository (machine config, 2026-11-29); the benchmark stays
on Sonnet so a prompt change is not credited to the larger model. The checker stays Opus.

No prompt or grader changed. Earlier `bench-verifier` rows run with the default (Opus verifier, Sonnet judge) are not comparable
with rows run on the new default; rows that passed `--model` and `--judge` explicitly are unaffected. To re-score saved results with `--score-only`, pass the
`--judge` and `--checker` they were graded with (`--judge sonnet` for results made on the old default): a saved grade made by a different judge or checker is reported `not graded`.

## 2026-11-29 (prompt change and case added): skill selection checks each changed file on its own

A live review of vouchington/vouchington-infra#658 at `635e7c7` approved a provider bump that also updates a test asserting the
exact provider pin (`expect(versions).toContain('version = "= 0.17.0"')`). The rules pillar never saw
`no-mistakes-rules:testing-rules`, which says "SHOULD NOT assert what a dependency owns (its messages, markup, call order, exact
versions or pins); assert your own outcome.": the selection step (Sonnet) chose `dependency-rules`, `infra-rules` and
`dependabot` only, though the changed-file index listed the test.

- **Prompt.** `buildSelectionPrompt` gains one line after "Pick every skill whose description matches…": "Check each changed
  file on its own: a file that matches a skill selects it even when the change is mostly about something else, such as a test
  edited in a dependency bump."
- **Case.** `vouchington-infra-658` in `cases.json`, positive, `expectedSkills: ["no-mistakes-rules:testing-rules"]`, one
  expected `low` rules finding at the assertion.
- **Bench.** `bench-selection` now runs the select step on Sonnet by default (it ran the default plan's Haiku); `--model`
  picks another.

Measured, Sonnet, the live run's exact selection input (title, `diff/INDEX.md`, the diff excerpt, the 67 installed skills,
the built-in targets) replayed through `selectSkills`:

| Prompt | testing-rules selected                                        | Cost  |
| ------ | ------------------------------------------------------------- | ----- |
| Before | 10 of 15 (the 5 misses chose the live run's set, or a subset) | $0.40 |
| After  | 15 of 15                                                      | $0.95 |

After, it also selected `no-mistakes-rules:typescript-rules` and `ratchet-code:typescript-authoring` in 12 of 15 (the test is
`.mts`), and `ratchet-github:dependabot` in 0 of 15 (before: 11 of 15). `bench-selection --case vouchington-infra-658
--attempts 5` on the after prompt: 5 of 5, $0.35. A synthetic fixture of the same shape passed 8 of 8 on the before prompt, so
it was not kept.

Tagged suite, `bench-selection --cases cases.json --cases synthetic.json --attempts 1 --model sonnet` (31 cases, before the
new case was added to `cases.json`):

| Prompt | Hits                                                                        | Unwanted | Targets  | Mean selected | Cost  |
| ------ | --------------------------------------------------------------------------- | -------- | -------- | ------------- | ----- |
| Before | 29 of 31 (missed `no-mistakes-4057-d2fd340`, `congruence-missing-real-run`) | 0 of 10  | 18 of 20 | 7.6           | $4.76 |
| After  | 29 of 31 (missed `vouchington-6282`, `congruence-missing-real-run`)         | 0 of 10  | 18 of 20 | 8.1           | $4.85 |

One attempt per case, so a single changed miss is within noise. **Not comparable:** every earlier `bench-selection` row (Haiku,
and the earlier prompt). Pillar, verifier and approval-check prompts are unchanged; `step-argv.json`'s two selection prompt
hashes changed.

## 2026-11-29 (prompt change, no run): the approval check states the verifier's two CI rules

no-mistakes #5011 at `a83ae79e` got a posted Comment with one `high`, "Rewritten `Positions` imports are out of rustfmt
order, so CI's format check fails". It was false: the repository's `cargo fmt --all -- --check` job passed on that head. Every
pillar and the verifier returned no findings, so the approval check (`refute.md`) raised it. Its step 3 only said to go "through
the verifier's standards", so the model never applied the two CI rules of `verifier.md` step 2: reject a defect a CI check
detects, and confirm a claim that CI fails only from that check's actual result.

- **Changed.** `refute.md` step 3 now quotes those two sentences of `verifier.md` step 2 verbatim. No schema, no code, and no
  other prompt changed.
- **No case.** The bench has no approval-check step: `bench` runs one pillar, `bench-verifier` runs the verifier on planted
  findings, and neither builds `approval-check-prompt.mts` or accepts `refute.md`. A case would need a new bench command (run
  directory, review-so-far input, schema), which is more than this fix. Nothing was run, so no number is quoted.
  `src/review/benchmark/refute-ci-rules.test.mts` pins the quote: it fails when `refute.md` and `verifier.md` drift apart.
- **Rows made non-comparable.** Every approval-check row, live or replayed (for example the 2026-11-24 `no-mistakes-3973`
  and `4024` live runs), from before this change. No bench row changes.

## 2026-11-29 (prompt change, three attempts per arm): a stated-outcome guarantee is `high` on its main path or a named case; an edge form stays `medium`

#4716 (no-mistakes) states that an unresolved call follows the configured policy, so nothing passes silently. Three review rounds
rated eight gaps of one kind `medium` (each a syntax form whose per-item call is neither checked nor reported); the fourth, and the
next head (`5553a437d0ce`), rated gaps of the same kind `high` citing the doc promise, and a `high` moved the verdict from Approve
to Comment. #266's rule ("does not hold on a path it covers", "a guarantee that fails on any path it claims to cover ... at least
`high`") made every hole in a broad completeness claim `high`. Now:

- `_contract.md`, "A stated purpose or outcome that fails": the guarantee fails when it "does not hold on its main path or on a case
  the title, description or its tests name"; the "any path it claims to cover" sentence is replaced. An uncovered edge form of a
  broad completeness claim stays `medium`, even when the description claims full coverage. Naming a category (such as rebinding)
  names its ordinary form and the forms the description or tests show, not every syntax form inside it.
- `verifier.md` repeats only the floor's scope. The false or reversed outcome, the four blocking conditions and `congruence.md`,
  `correctness.md` and `docs/review.md` (which only point at the rule) are unchanged.

Read of the #4716 head `5553a437d0ce` findings (three `high`): PHP namespaced calls `\a\b\fn()` never match a sink (ordinary PHP
calling form, main path: stays `high`). Go `var` declarations not counted as rebindings, and rebindings inside closures not
tracked: the description does not mention rebinding, the rule doc says "Rebinding ... [is] unanalyzable", and one test shows a
Python `fetch = callback` assignment. Rebinding is a named category, but a Go `var` form and a rebinding inside a closure are rarer
forms nothing shows: edge forms, `medium`. Case `stated-outcome-named-category` encodes that read. Not run on #4716 itself.

New fixture cases (`synthetic.json`, `fixtures/stated-outcome-*`), each fed one planted `high` correctness finding
(`planted-findings/raw/correctness/`), `bench-verifier` on the default Opus verifier, `--no-rules`, judge Sonnet, checker Opus:

| Case                            | Expected         | `origin/main` prompt (`366884d`)  | New prompt, first wording (3) | New prompt, final wording (3)       |
| ------------------------------- | ---------------- | --------------------------------- | ----------------------------- | ----------------------------------- |
| `stated-outcome-edge-form`      | `medium`         | blocking, blocking, high (0 of 3) | `medium` x3 (3 of 3)          | `medium`, `medium`, `high` (2 of 3) |
| `stated-outcome-named-case`     | `high` or higher | blocking x3 (3 of 3)              | blocking x3 (3 of 3)          | blocking x3 (3 of 3)                |
| `stated-outcome-named-category` | `medium`         | `high` x3 (0 of 3)                | `high` x3 (0 of 3)            | `medium`, `medium`, `high` (2 of 3) |

- **First vs final wording.** The first wording lacked the "named category" sentence; it was measured on the first two cases in the main batch and on the category case afterwards.
  The final wording adds that sentence and the third case. The two `high` attempts are failures to lower: the rule does not drop
  the finding every time, so the claim is "lowers in 2 of 3", not a fixed rate. Not re-run on a larger n.
- **`stated-outcome-named-case` is blocking, not `high`.** The case expects at least `high`; the verifier rates the false guarantee
  `blocking` in every run on either prompt, which the rule allows when its four conditions hold. It does not separate the two
  prompts: it is a guard that the narrowing keeps a named-case failure at `high` or above.
- **Side findings.** The verifier also raised `medium` or `low` congruence findings (tests do not cover `advise`; no real run) on
  the fixtures; they are not part of the cases.
- **Cost (verifier only, judge and checker not counted).** `origin/main` arm on the first two cases about $0.87 for 6 case runs;
  first-wording arm about $0.98 for 6; final wording about $1.40 for 9; `origin/main` on the category case about $0.41 for 3; first
  wording on the category case about $0.45 for 3 (run afterwards, see below). About $4.11 in total. Cache creation dominates the
  first run of each batch.
- **First wording on the category case.** Run afterwards to decide whether the category sentence earns its place: `high` in 3 of 3
  (0 of 3 `medium`), the same as `origin/main`. Only the final wording lowers it (2 of 3), so the sentence stays.
- **Rows made non-comparable.** Every row: `_contract.md` is read by every pillar and the verifier, and `verifier.md` changed.
  Specifically any earlier case whose expected severity depended on a hole in a broad claim rated `high` by "any path it claims to
  cover" (none in the suite), and `no-mistakes-4891-a8f176c` / `vouchington-6800-30912b6` / the 2026-11-28 `#262` stated-outcome
  rows (their stated outcome fails on a main path or named case, so they should not move, but they were not re-run).

## 2026-11-29 (verdict change, no run): a lockfile-only Dependabot pull request is approved, not skipped

Under the `light` author rule (Dependabot by default), a pull request that changes only lockfiles, with `upgrades` not found, used
to get a `Code review skipped` COMMENT, which left a merge policy's review seat empty. It now gets plan mode `approve`: no pillar,
verifier or evidence step runs, `review` writes a `review.json` with no findings, and `post` sends it as an Approve (marker
`verdict=Approve`, the approval label, the approval check run). The `skip` author rule and `--effort` are unchanged.
An enabled `upgrades` check that did not finish (no checkout, an unreadable or uncomparable lockfile, a git failure) gives a light review, not
the approval. The approval keeps the `Depends on` list that `prepare` found.

No row becomes non-comparable. No prompt, schema or contract changed, and no model call was added or removed from a benchmark
case: a benchmark case runs pillars and the verifier directly, never `chooseMode`, and every case already has a full or light plan.
Only live reviews of lockfile-only Dependabot pull requests change.

## 2026-11-29 (input change, no run): `prepare` compares against the base branch's current tip when GitHub's `baseRefOid` is stale

A pull request rebased onto a newer base branch keeps GitHub's old `baseRefOid`, so the diff, the changed-file list, the line count
and every `baseSha` consumer saw the base branch's own commits as the pull request's (no-mistakes#4834: 2682 files listed, 33
real). With a checkout, `prepare` now fetches `refs/heads/<baseRefName>` and uses its tip as the base when it descends from
`baseRefOid`; the files and line counts come from local `git diff --numstat -M`.

No row becomes non-comparable. No benchmark case goes through `prepareReview`, `createGhPrepareIo` or `localPullDiff`: a repository
case pins `baseSha` and `headSha` and builds its own tree (`snapshot-tree.mts`, `focus-prepare.mts`), and a fixture case has no
base. Their prompts, diffs and facts are unchanged. Only live reviews of pull requests rebased onto a newer base change.

## 2026-11-29 (prompt change and case added, two attempts per arm): a style preference no rule states is not a finding

A live review of no-mistakes#4905 at `4dc5406` kept a `low` rules finding that a rule doc paragraph "is rewrapped unevenly"
(`docs/rules/queue-no-enqueue-in-transaction.md:46-47`). The rules pillar cited "the documentation skill" for docs being easy to
read and diff. No rule states it: `ratchet-workflows:documentation` says nothing about wrapping, nor does the repository's
`AGENTS.md`, and CI formats only `packages/`, so it is not CI-verifiable either. Two prompts disagreed: `_contract.md` says
"style preferences ... are not findings", while `rules.md` rated "style preferences" `medium` or `low`. Now:

- `_contract.md`: a finding that cites a rule quotes the words that state it; when the cited rule does not say what the finding
  asks, it is a style preference and is dropped.
- `rules.md`: style preferences are out of the `medium`/`low` line; one no rule states is not a finding.

New negative case `no-mistakes-4905-4dc5406`, with the pillar's finding planted under `planted-findings/raw/rules/`.

`bench-verifier --model opus --judge sonnet`; "Before" is `--prompts` from `origin/main` at `d9b1c0d`:

| Case                                       | Rules        | Before (main)                   | After                 |
| ------------------------------------------ | ------------ | ------------------------------- | --------------------- |
| `no-mistakes-4905-4dc5406` (negative)      | `--no-rules` | wrap finding kept `low`, 2 of 2 | dropped, 2 of 2       |
| `vouchington-clients-38` (guard, `medium`) | staged       | kept `medium`, 2 of 2           | kept `medium`, 2 of 2 |

- **Guard.** `vouchington-clients-38` has no planted file in the repository; the run planted its expected claim as a rules
  finding that names `ratchet-github:dependabot` without quoting it, to check the new clause does not drop a real rule finding
  for a missing quote. A first guard run with `--no-rules` dropped it on both prompts ("no package-family policy exists in the
  tree"), so it measures nothing without the skill staged.
- **Side findings.** On #4905 the verifier also raised a `low` congruence finding (the "Maintenance" change class versus new
  reports) in 3 of 4 attempts on either prompt; it is not part of the case.
- **Not covered.** The rules pillar itself was not run on #4905; only the verifier was.
- **Cost.** Opus about $4.70 for 12 case attempts (judge not counted), $1.26 of it the guard run that measured nothing.
- **Rows made non-comparable.** Every row: `_contract.md` is read by every pillar and the verifier.

## 2026-11-29 (prompt change, two attempts per arm): a false positive or a fixed wrong report is not a breaking change

Both of Sol's `blocking` over-ratings in the entry below went through `congruence.md`'s breaking-change list, which Sol read
literally. On #4891 the list says a changed exit code (0 to nonzero, "or the reverse") is breaking, so a fix that stops a wrong
report became an undeclared break. On #4890 it says an input that passed and now fails is breaking "even when the new report is
correct", so a new false positive became an undeclared break to declare rather than a bug to fix. `congruence.md` now lists
what is not breaking, even where the exit code changes:

- a wrong report (a false positive): the defect is the report, rated under correctness on the normal scale;
- a fixed wrong report: an input that failed only because the tool reported it wrongly now passes;
- a change the repository's own rules class as not breaking: when the description names a change class, or the repository
  has a document defining what breaking means for it, that document decides for the kinds of change it covers.

A correct new report on input that passed stays breaking, as #216 decided.

`bench-verifier --judge sonnet --no-rules`, two attempts per arm. Sol is `--harness codex --model gpt-6.2-sol
--reads-outside-checkout`; "Before" is `--prompts` from `origin/main` at `08dd7c6`:

| Case                                           | Verifier | Before (main)                       | After                                        |
| ---------------------------------------------- | -------- | ----------------------------------- | -------------------------------------------- |
| `no-mistakes-4891-a8f176c` (negative)          | Sol      | planted `blocking` kept, 2 of 2     | dropped, 2 of 2 (one `low` real-run finding) |
| `no-mistakes-4890-f82b103` (`medium` expected) | Sol      | `blocking` under congruence, 2 of 2 | `high` under correctness, 2 of 2             |
| `no-mistakes-4891-a8f176c`                     | Opus     | dropped (one attempt, entry below)  | dropped, 2 of 2                              |
| `no-mistakes-4890-f82b103`                     | Opus     | `low` (one attempt, entry below)    | `low`, 2 of 2                                |
| `congruence-undocumented-unused-allow-failure` | Opus     | `blocking` (2026-11-27)             | `blocking`, 2 of 2                           |
| `congruence-undocumented-unused-allow-failure` | Sol      | not run                             | `blocking`, 2 of 2                           |
| `congruence-acknowledged-breaking`             | Opus/Sol | `medium` (Opus, 2026-11-27)         | `medium`, 2 of 2 each                        |
| `congruence-declared-breaking-vague`           | Opus     | `medium` (2026-11-27)               | `medium`, 2 of 2                             |

- **What it fixes.** #4891 is fixed on Sol. #4890 moves from `blocking` to `high`, one rank above the person's `medium`
  (severity agreement credits it; the raw severity is still high). Sol's `high` there is a correctness rating, not the
  breaking-change clause. Opus is unchanged and still rates #4890 `low`, one below.
- **Not covered.** `congruence-documented-unused-allow-failure` (negative) was not run: it has no pillar findings, so
  `bench-verifier` skips it. `vouchington-6800-30912b6` was not run: Sol's `high` on the 429 wait there follows "a stated purpose
  that fails is at least `high`", not this clause.
- **Cost.** Opus about $2.70 for 10 case attempts (judge not counted). Sol 170k to 290k input tokens per case attempt.
- **Rows made non-comparable.** Every `bench-verifier` row and every congruence row (`congruence.md` changed). Pillar rows
  other than congruence are unaffected.

## 2026-11-29 (flag and two cases added, one attempt each): `bench-verifier --harness`, and Sol's over-rated findings on no-mistakes#4891 and #4890

`bench-verifier` now takes `--harness <name> --model <id> --reads-outside-checkout`, as `bench` does for a pillar. Only the verifier
step moves (the judge and checker stay on Claude); the raw result records `harness`, and `summary.md` and `summary.json` label the
rows ("Harness: verifier on codex; ... not comparable with Claude rows"; cost shows a dash). The harness and grant are part of the
run's inputs, so a saved Claude output is not reused for a Codex run. A refusal (unknown harness, no `--model`, a grant on Claude,
an adapter that cannot confine the step) stops the command before any work. Two cases come from live reviews whose verifier ran on
`codex:gpt-6.2-sol`; each plants Sol's finding (verbatim, `blocking`) in `planted-findings/raw/`:

- `no-mistakes-4891-a8f176c` (negative, head `a8f176c8`, planted under `congruence`): "Declare the change to `check` exit status"
  for a fix that stops a false positive in an opt-in rule. The change classes' "Changing an exit code" means changing what a code
  means, and the doc makes a correctness fix to an opt-in rule `None`; a person withdrew it. A negative case with a `congruence` raw
  file is fed to the verifier as is (`collectVerifierInput` reads every pillar's raw file), and with no expectation nothing is judged.
- `no-mistakes-4890-f82b103` (positive, head `f82b1031`, planted under `correctness`): a real false positive (a callback that only
  returns a closure is reported) rated `blocking`; expected at `medium`, `{pillar: correctness, path: ...fanout.js, lines: 72-86}`.
  The judge matches the planted finding to that expectation and a planted copy under `design` tests the merge. Severity agreement
  credits an output within one rank of `medium`, so `high` also agrees; read the raw output severity for the real answer.
- Both descriptions were edited after the head; `body` is the description as the review read it (`context.json` of the run).

**Pilot (one attempt per arm, not a rate).** `bench-verifier --judge sonnet --no-rules --prompts skills/review/references`:

| Case            | Verifier            | Planted finding                                                | Output                                 | Cost or tokens                   |
| --------------- | ------------------- | -------------------------------------------------------------- | -------------------------------------- | -------------------------------- |
| 4891 (negative) | Claude Opus         | dropped                                                        | one new `low` (add a before/after run) | $0.29                            |
| 4891 (negative) | Codex `gpt-6.2-sol` | kept at `blocking` (the Opus checker refuted it)               | plus two `low`                         | 326k in, 2.2k out; checker $0.21 |
| 4890 (positive) | Claude Opus         | kept, lowered to `correctness` `low` (severity agreement 100%) | 1 finding                              | $0.42                            |
| 4890 (positive) | Codex `gpt-6.2-sol` | kept at `blocking` (severity agreement 0%)                     | 1 finding                              | 203k in, 1.5k out                |

Sol reproduced the over-rating in both cases; Opus did not. Opus went to `low` on #4890, below the `medium` a person chose.

- **Rows made non-comparable.** None: new cases and a new option. Rows on another harness are labeled and not comparable with Claude rows.

## 2026-11-29 (case changed, one attempt): `vouchington-6800-30912b6` also expects the 429 wait, at `medium`

The author of vouchington/vouchington#6800 answered review 6101846878: the wait after a 429 is a bug, and the hostname should
be due again once `rate_limit_ends_at` passes. That settles the label the entry below left out. The case now also expects, under
`congruence` at `medium`, that a URL in neither tier that gets a 429 after `crawl_swept_at` is stamped
(`dispatch-per-hostname.mts:169`) waits for the next sweep, because hostname admission gates on `crawl_swept_at`
(`hostname-dispatch-candidates.mts:28`), against acceptance criterion 6. `hostname-dispatch-candidates.mts` joins
`expectedReads`. Sol filed it under correctness at high; `congruence` is a judgment that the claim is a description and
code disagreement, and a correctness finding at the same place is a loose fit.

- **Pilot (one attempt, not a rate).** `bench-verifier --case vouchington-6800-30912b6 --model opus --judge sonnet --no-rules`
  with no input findings: 0 of 2, no findings at all, $0.46. In the entry below the same verifier kept this claim when it
  was given it as a planted finding, so the miss is in raising it, not in judging it.
- **Rows made non-comparable.** Earlier rows of this case (one expectation, the entry below).

## 2026-11-29 (case added, one attempt): `vouchington-6800-30912b6`, crawling docs left stale by a 429 change

Mined from vouchington/vouchington#6800 at `30912b67`. The all-Claude review approved with no finding; the Codex verifier
replay (the 2026-11-28 entry below) raised that `reference-crawling-error-handling.md:20` and
`reference-crawling-components.md:95-96` still say a 429 re-enqueues the job, and the review posted it as a low. The case
expects that claim under `congruence`, with both docs in `expectedReads`.

- **Pilot (one attempt, not a rate).** `bench-verifier --case vouchington-6800-30912b6 --model opus --judge sonnet --no-rules`,
  fed Sol's high finding on `outcomes.mts:17` (a URL rate-limited after its hostname sweep waits about a day) as a planted
  correctness finding. Docs recall 0 of 1: the verifier checked `RSS-FEED-CRAWLING.md` and `ci.md` and called them accurate,
  and opened neither expected doc. It kept the planted high, and the Opus checker confirmed it holds. Cost $0.59 verifier plus
  $0.27 checker.
- **Why the planted finding is not a negative.** The review session dropped it as an owner decision: the description says "the
  URL is due again once `rate_limit_ends_at` passes or its tier/hostname interval elapses", and decision 6 says "Keep the code as
  it is". The verifier read the same sentence as either one being enough, which the code does not do for a URL in neither tier
  (`hostname-dispatch-candidates.mts:28` gates on `crawl_swept_at`). Both readings fit the words, so the label is disputed, and
  the planted finding was removed from the case rather than scored. A person who owns #6800 can settle it.
- **Rows made non-comparable.** None: a new case.

## 2026-11-28 (prompt change, one replay): the verifier and approval-check prompts no longer forbid every command

Cause, from the run directory of vouchington/vouchington#6800 at `30912b67` reviewed with `verifier=codex:gpt-6.2-sol`: the Codex
verifier read nothing and dropped all three candidates ("could not be verified against the head and base"). Its summary says the
"available tools could not read the local review files under the headless run's no-command restriction". The verifier and
approval-check prompts said "Do not post anything, run commands, dispatch subagents, or write files", and Codex reads files only
through its shell tool, so it obeyed and read nothing. The Codex pillars, whose prompts carry no such sentence, read files and
produced candidates in the same run. Claude steps are unaffected: their tool grants, not the sentence, keep them off the shell.

- **Change.** Both prompts now say "Do not post anything, dispatch subagents, or write files, and run no command that changes
  anything (a command that only reads files is fine)". The Codex harness also parses `command_execution` events into `reads` and
  `searches` for a transcript step, and a rejected answer or failed process keeps each failed command with the start of its output.
- **Rows made non-comparable.** Every verifier row (bench `verify` and end-to-end `review`) and every approval-check row, on any
  harness: the static prefix changed. Pillar rows are unchanged.
- **Replay 2026-11-29 (one attempt).** `review --no-claim` of #6800 at `30912b67` from this branch, with the same flags (Terra on
  design, correctness and blast-radius; `verifier=codex:gpt-6.2-sol`). The verifier now reads: 1,288,692 input tokens and 6,917 output
  tokens, against 130,536 and 496 before. The pillars raised no candidates this time; the verifier raised 4 of its own (2 high, 2
  medium) and the verdict was Comment, against Approve from the all-Claude review of the same head. One high matches the hostname
  sweep high a Terra pillar raised in the earlier run. Whether they are real, and Sol against Opus, is not measured here.

## 2026-11-29 (no run): pillars save their reads and searches; the `claude` agent type is denied

- **Saved reads.** `pillars/<pillar>.json` now keeps the files each pillar opened (`reads`) and the Grep and Glob patterns it ran
  (`searches`), which the harness already collected and dropped. No prompt changes. This is the measurement behind #270: across 24
  recent first reviews with 5 or more hand-written changed files, no pillar opened roughly 40% to 97% of them (median about 65%).
- **Agent deny list.** Claude Code 2.1.332 lists a `claude` agent type beside `explorer` in every step that may dispatch one, and
  that type runs on the user's default model. It is now denied with the other built-in types, so the agent listing a step sees
  loses one line. No transcript in the 6799 runs dispatched it. No rows become non-comparable; no case can show the change, and
  `src/harness/claude-args.test.mts` and `src/review/run/step-argv.test.mts` cover it.

## 2026-11-28 (case, code and prompt change, measured 3 and 2 attempts): a line budget the repository's check sets is not reported (`no-mistakes-4024-367c9ab`)

Cause, from the run directory of jongleberry/no-mistakes#4024 at `367c9abe` (code-reviewer#253): the rules pillar reported
`shell_compatibility.rs` at 202 lines against the 200-line limit in the repository's `AGENTS.md:64`; the verifier kept it as `low`.
`.no-mistakes.yml` sets `rust-max-lines-per-file` with `srcMax: 200`, and CI runs `no-mistakes check`. Neither step opened
`.no-mistakes.yml` or a workflow: the pillar read only `AGENTS.md` and `rules/INDEX.md`, the verifier only `AGENTS.md` and the file.
`AGENTS.md` says that rule counts code lines, not physical lines, "so a passing check does not establish" the limit, and the
verifier rewrote that into the finding as a reason to keep it. The CI-verifiable rule (#231, #233) was in both prompts, but nothing
pointed at the repository's check configuration, and the repository's own sentence argued against it.

- **Change, code.** A new context section, `repository-checks`, names (paths only, from the base ref) the root files that configure
  the repository's checks (`.no-mistakes*`, lint and format configs, `.jscpd*`, `cspell*` and so on) and the files in
  `.github/workflows/`. The pillars read it in `review-context.md` and the verifier gets the same file.
- **Change, prompt.** The pillar prompt's context paragraph names the section. The verifier's context paragraph (only when a context
  file was built) says to open the file that sets a limit before keeping a size or count finding. `verifier.md` step 2 gains one
  sentence: a size or count limit is a defect CI reports; open the check configuration, and reject the finding when a check sets
  that limit, even when the repository's text says the check counts differently.
- **Case.** `no-mistakes-4024-367c9ab` (negative, expects no finding), with the posted finding planted in
  `planted-findings/raw/rules/no-mistakes-4024-367c9ab.json`. The `verifier.md` sentence is the part the bench can show: a bench
  verifier has no context file, so it does not see the section or the context paragraph.
- **Rows made non-comparable.** Every `bench-verifier` row (the `verifier.md` text changed), every `--excerpts` pillar row, and every
  end-to-end review that builds a context file.
- **Measured 2026-11-29.** `bench-verifier --case no-mistakes-4024-367c9ab --model sonnet --judge opus --no-rules`, findings
  before → after: this branch's prompts 1.0 → 0.0 in 3 of 3 attempts ($0.10 to $0.19 each); `main` (`f93155f`) prompts 1.0 → 1.0
  in 2 of 2 ($0.09 to $0.11). Parallel attempts that share one `--findings-from` directory race on its clone cache; run them one at a
  time.
- **After the run, from review.** Both sentences now also require that CI runs the check and that its scope includes the file before
  the finding is dropped. The attempts above used the earlier wording; in no-mistakes CI runs `no-mistakes check` on every file, so
  the case's expectation is unchanged.

## 2026-11-28 (code and prompt change, no run): the repository's own instructions are quoted to the pillars and the verifier

Cause, from the run directories of vouchington/vouchington#6799 at `52fb7b73` and #6817 at `bbd207d5`: both reviews flagged an
in-place edit to an existing migration, which `backend/data-stores/psql/AGENTS.md` ("Prelaunch storage") says to do before launch.
That file was staged under `rules/repo/` and listed in `rules/INDEX.md`, but only as a path ("Read the instructions that apply").
`review-context.md` quoted the selected skills (`no-mistakes-rules:postgresql-rules`, `ratchet-backend:postgres-schema-design`)
verbatim and no repository instruction. The blast-radius pillar's `skills` was empty and its finding hedges ("almost certainly
run"). The verifier is given no rules path and no context file, so it settled the finding from the code alone and kept it.

- **Change.** A new context section, `repository-instructions`, quotes each staged base-ref `AGENTS.md` and `CLAUDE.md` that covers
  a changed path, by whole section, nearest directory first, 6000 characters a file and 16000 in all, with the path of the full file.
  The pillar prompt's context paragraph now calls them trusted policy that overrides an installed skill. The verifier prompt gains a
  paragraph, only when a context file was built, that points at the section and tells it to drop a finding the instructions
  for the changed path say to do. No `_contract.md` or `verifier.md` text changed.
- **Rows made non-comparable.** The pillar prompt changed only in the context paragraph, which a bench run includes only with
  `--excerpts`: every `--excerpts` row is non-comparable. A bench verifier prompt has no context file, so bench verifier rows are
  unchanged. Every end-to-end review (`review`) that builds a context file is non-comparable with one made before this change.
- **No run.** The change is code (what the context holds and who is given it), covered by unit tests; no bench case or number
  is added.

## 2026-11-28 (prompt change, pilot): a false or reversed stated outcome blocks; the correctness pillar reads callers at every effort

Refs jongleberry/code-reviewer#262 (the pull request closes it). Prompt changes: `_contract.md` has one rule, "A stated purpose or outcome that fails", which
now also covers a stated outcome that is false (the problem is not there, or the diff does not fix it) or reversed (the diff makes it
worse): at least `high`, and `blocking` when the four conditions hold, whatever the diff size, with the #6793 `role="alert"` case as an
example that meets them. A review of the first version found it said `blocking` outright, which contradicted the four-condition bar and
the pillar bars, so the two bullets were merged. An undocumented behavior change stays `medium` and never blocks. `congruence.md` points
its "Blocking bar" and "Undocumented behavior changes" to that rule, and its Scope gains a bullet: for each problem the description says it
fixes, search the whole repository for what already handles it and open the code that sets the value and the shared function it passes
through. `correctness.md`'s "Blocking bar" points to the rule, and it gains one paragraph: at every effort, when the diff changes
behavior other components observe, open the callers, the code the changed lines feed into, and what already does the same job. `verifier.md` "Severity"
and `docs/review.md` point to the rule. The planner's effort choice is unchanged, and no code changed: blocking is decided by the
model's severity and the verdict derived from it (verifier "Verdict"), so there is no code path or unit test to extend.

Run (the pillar only, Sonnet 5.5, judge Opus, `--select`, `--jobs 1`, one `bench` run per attempt):

| Prompt version                                                                      | Attempts | Caught | Severities of the findings                       | Cost per run   |
| ----------------------------------------------------------------------------------- | -------- | ------ | ------------------------------------------------ | -------------- |
| `93fbe52` (baseline, from the case-adding entry)                                    | 1        | 0 of 1 | none                                             | $0.12          |
| contract and blocking bar only (intermediate)                                       | 3        | 0 of 3 | none, none, none                                 | $0.13          |
| plus "search for what already handles it" (intermediate)                            | 3        | 1 of 3 | none, none, high                                 | $0.13 to $0.19 |
| first shipped version, d417131: separate `blocking` bullet (intermediate)           | 3        | 2 of 3 | blocking and medium; blocking and blocking; none | $0.13 to $0.20 |
| merged rule, search only in the blocking bar (intermediate)                         | 3        | 0 of 3 | none, none, none                                 | $0.13          |
| merged rule, search in Scope, still changed files only (intermediate)               | 3        | 0 of 3 | none, none, none                                 | $0.13          |
| merged rule, search in Scope naming the code that sets and reports (final, 03254ba) | 3        | 2 of 3 | blocking and low; none; blocking and high        | $0.13 to $0.20 |

- **Result: a pilot, not a rate.** The final text caught the claim in 2 of 3 attempts, `blocking` in both (the case expects `medium`;
  the judge scored severity agreement on one of them). The miss opened none of the files. Earlier rows are intermediate edits from the
  same session and are not the shipped text; the same text changes moved the result between 0 of 3 and 2 of 3, so this is noisy.
  Pillar cost on the target case $2.63 over the 18 attempts of this change (the table's first row is the earlier pilot, 19 rows in all), the final text $0.52. The final text is the prompts of 03254ba; 506503f changed only this file.
- **Tried and reverted: a generic worked example.** On the review of this change, the `role="alert"` example in `_contract.md` (and in
  `correctness.md`) was replaced with a generic one (adding retries to a call whose client already retries, which doubles them) and
  removed from `correctness.md`. Target case, 3 attempts, same command as above: 0 of 3 (none, none, none; $0.13 per run, $0.39 in all).
  The agreed bar was 2 of 3 or better, so the text was reverted to 03254ba's and the negatives were not re-run. The table above is
  unchanged: these 3 attempts are not rows in it, and the cost line counts them separately (21 attempts of this change, $3.02). One
  attempt set, so the drop may be noise; the example is the one the case was written from, which may also be why it helps.
- **Two sentences added to the contract, then a control.** CodeRabbit asked for two clarifications in the stated-purpose rule: a
  stated outcome the diff does not deliver meets condition 3 (so a pull request that says it fixes an existing defect and leaves it in
  place can block, and is not `preExisting`), and a guarantee that fails on any path it claims to cover is rated at least `high`
  ("only partly" is for a goal partly delivered). Target case, 3 attempts, same command: 0 of 3 (none, none, none; $0.13 per run,
  $0.39). To tell the text from noise, the same case ran 3 attempts on the prompts of 7d1705c (without the two sentences): also 0 of 3
  ($0.40). So the two sentences do not change the pilot result, but the text that caught 2 of 3 at 03254ba now catches 0 of 3, so the
  2 of 3 above is not reproduced and is within the noise of 3 attempts, or the model's behavior moved. The negatives were not re-run
  (the bar for that was a target of 2 of 3). These 6 attempts are not rows in the table; with them the cost line is 27 attempts of this
  change and $3.81.
- **Regressions.** Congruence on 3 fixture negatives (`congruence-test-only-with-helper`, `congruence-description-command-paths-resolve`,
  `congruence-documented-unused-allow-failure`) and correctness on 4 (`correctness-read-then-act-rechecked`,
  `correctness-gate-operators-complete`, `correctness-strict-config-nested-complete`, `correctness-eslint-destructure-guarded`), one
  attempt each, run on the first shipped version and again on the final text: no `blocking` or `high` finding, 0% false alarms by the
  judge. The final text gave 3 `medium` findings (1 on `congruence-description-command-paths-resolve`, 2 on
  `correctness-eslint-destructure-guarded`); the `origin/main` prompts gave the same cases 1, and 2 plus a `low`, and a `medium`
  on `correctness-gate-operators-complete`. One attempt each, so a difference of one finding is noise.
- **Not measured.** The low-effort correctness path (2b) has no case: `vouchington-6793-ded4ead` expects only a congruence claim, so
  `bench --pillar correctness --effort low` skips it. The effect on the correctness pillar is untested; the rule is a prompt paragraph.
  The verdict half (Approve to Request changes) is still not scored, as the case format has no expected verdict.
- **Not comparable.** Every earlier row of the congruence and correctness pillars (the contract and both pillar prompts changed), the
  verifier rows (`verifier.md` changed), and any run that quotes the old "a title or description problem is `medium` at most" line.
- **Merged without meeting the hold.** On 2026-11-29 the user had this merged as is. The hold on the pull request asked for a
  second false-claim case of another kind, 5 or more attempts per false-claim case on main and on the branch, and the 7 negatives
  on the branch; none of that was run. The rule's measured effect on `vouchington-6793-ded4ead` is therefore unknown: the last
  6 attempts caught it 0 of 3 on the branch and 0 of 3 on the text without the final two sentences.

## 2026-11-28 (case added, one attempt): `vouchington-6793-ded4ead`, a severity and verdict miss on a false accessibility claim

Mined from vouchington/vouchington#6793 (a closed draft) at `ded4ead6`: the description says the error paragraphs on /my/data
(`web/app/(my)/my/data/data-request-section.tsx`, `delete-account-dialog.tsx`) were silent for screen readers and adds
`role='alert'`. They were not silent: `onError()` already calls `toast.error(message)` (`web/lib/on-error/on-error.ts:33`), its
return value feeds `setError` (`use-data-request.ts:55` and `:85`), and Sonner toasts are live regions. So the change
announces each request and delete error twice, interrupts a screen reader with errors set with no user action
(`use-data-request.ts:27` and `:33`), and leaves the one path that really was silent (the 409 fallback) untouched.

- **The observed miss.** The reviewer ran at low effort, chosen by its planner for the small diff. It gave one **low** finding at
  `data-request-section.tsx:106` (errors may be announced twice, for the toast reason above) and the verdict **Approve**. A person
  judged the same facts to be **medium or higher with a blocking verdict** (Request changes): the stated purpose is false and the net
  effect works against it. The miss is in the severity and the verdict, not in what was seen.
- **What the case encodes.** One expected claim, `congruence`, `medium`, on `data-request-section.tsx`: the change contradicts its
  own stated purpose (already announced by the toast, double announcements and unprompted interruptions added, the silent 409 path
  untouched). `expectedReads` names `data-request-section.tsx`, `use-data-request.ts` and `web/lib/on-error/on-error.ts`. `body` is
  the description at `ded4ead6` without its Provenance block. `expectedSkills` is absent: no installed skill states the rule.
- **A blocking verdict cannot be expressed.** An expected finding takes a `severity` and the bench scores findings against it; a case
  has no expected verdict or blocking expectation, and the format was not extended. The case scores the claim and its severity
  (`medium` is the floor of what the person judged); the Approve to Request changes half of the miss is not scored.
- **What the case cannot separate.** Pillar-only runs do not choose an effort level or produce a verdict, so the low effort the
  planner chose and the verdict are not reproduced here; a claim caught at `medium` or higher in this case says the pillar can see
  it, not that a full review would block. Which pillar owns the claim is a judgment (`congruence`, the description against the diff);
  a `correctness` or `design` finding at the same place would count as a loose fit.

Run: `bench --pillar congruence --case vouchington-6793-ded4ead --model sonnet --judge opus --select --jobs 1`, prompts from
`skills/review/references/pillars` at `93fbe52`, **1 attempt** (a pilot). Raw results were in the session scratchpad and are not kept.

| Case                       | Expected claims | Caught | Findings | Expected reads opened | Cost (pillar only) | Turns |
| -------------------------- | --------------- | ------ | -------- | --------------------- | ------------------ | ----- |
| `vouchington-6793-ded4ead` | 1               | 0 of 1 | 0        | 0 of 3                | $0.12              | 6.0   |

- **Result: a miss on the current prompts, not a rate.** The run reported no finding and opened none of the three files, as in the
  hook-harness-49 pilot. The `--no-rules` arm and further attempts were not run, so this does not separate a selection failure from
  a reviewer miss.
- **Not comparable.** Nothing: no prompt, schema or contract changed, and no earlier row covers this case.

## 2026-11-28 (case added, one attempt): `hook-harness-49-d8c85c9`, a dispatch-then-list race in skill text

Refs jongleberry/code-reviewer#257 (part of #225, class 1, read-then-act). Mined from jongleberry/hook-harness#49 at `d8c85c9c`:
`plugins/hook-harness/skills/hook-harness/SKILL.md:49` tells an agent to find the run it just dispatched with `gh run list ...
--limit 1`, which can return the previous run when GitHub lists the new one late. Our reviewer approved `d8c85c9c`, `d5b5a333` and
`15461f66` without flagging it; CodeRabbit flagged the lookup on `d8c85c9c`; the fix (jongleberry/hook-harness#52) takes the run ID
from the URL `gh workflow run` prints. One expected claim, `correctness`, `medium`. No prompt changed.

Run: `bench --pillar correctness --case hook-harness-49-d8c85c9 --model sonnet --judge opus --select`, prompts from
`skills/review/references/pillars` at `8161521`, **1 attempt** (a pilot, as `benchmarks/review/AGENTS.md` asks for a new case).
Raw results were in `$TMPDIR` and are not kept.

| Case                      | Expected claims | Caught | Findings | Expected reads opened | Cost (pillar only) | Turns |
| ------------------------- | --------------- | ------ | -------- | --------------------- | ------------------ | ----- |
| `hook-harness-49-d8c85c9` | 1               | 0 of 1 | 0        | 0 of 1                | $0.14              | 7.0   |

- **Result: a miss on the current prompts.** The run reported no finding and never opened `SKILL.md`, the file the claim is about
  (it is the one file in the diff that holds the lookup). This matches the three mined misses of #246: the reviewer does not open
  the file. The `--no-rules` arm and further attempts were not run, so this is not a rate and does not separate a selection
  failure from a reviewer miss.
- **Case notes.** `body` is the description as it read at 2026-11-28T09:21Z, before the reviews, without the CodeRabbit summary
  block. Severity `medium` is a judgment (the window is seconds and the wrong ID is caught only if the agent compares `runId`s);
  CodeRabbit rated it Minor. `expectedSkills` is absent because no installed skill states the rule. The defect is in prose an agent
  runs, not in code, so the case also asks whether the read-then-act line of `correctness.md` applies to instructions in a skill or
  doc; one miss does not answer that.
- **Not comparable.** Nothing: no prompt, schema or contract changed, and no earlier row covers this case.

## 2026-11-27 (prompt change, measured): correctness pillar searches code the diff depends on

Prompt change in `skills/review/references/pillars/correctness.md`: before the pillar concludes it names each definition
the change adds or alters, searches the repository for its name and for the token the change adds (`Grep`; `git grep` or
`ast-grep` only where the run has a shell, which a default pillar run does not), and opens the sites that show a gap. The
three mined misses of #246 (`no-mistakes-4604-9d3ea80`, `supervisor-65-417fd1b`, `code-reviewer-210-fe45b7e`) share one cause:
the defect is in a file the diff does not show. Nothing is precomputed into `.review/`.

Run: `bench --pillar correctness --model sonnet --judge opus --no-rules`, 3 attempts each (3 separate `bench` runs, so
scores are over 3 runs), prompts from `skills/review/references/pillars`. Raw results were in `$TMPDIR` and are not kept.
Cost is the pillar run only (judge not counted). Recall counts expected claims: 210 and 65 have two, 4604 has one.

| Case                | Expected claims | Before (main) | After v1    | After v2    | After v3 (shipped) | Opus medium, v3 |
| ------------------- | --------------- | ------------- | ----------- | ----------- | ------------------ | --------------- |
| code-reviewer-210   | 2 (1 external)  | 1 of 6        | 0 of 6      | 0 of 6      | 0 of 6             | 0 of 6          |
| supervisor-65       | 2               | 0 of 6        | 1 of 6      | 0 of 6      | 0 of 6             | 3 of 6          |
| no-mistakes-4604    | 1               | 0 of 3        | 0 of 3      | 0 of 3      | 0 of 3             | 0 of 3          |
| Cost per run (mean) | n/a             | $0.12-$0.14   | $0.11-$0.13 | $0.12-$0.13 | $0.12-$0.15        | $0.41-$0.91     |
| Turns per run       | n/a             | 8.7-11.0      | 9.3-12.7    | 9.7-13.7    | 10.0-14.3          | 13-41           |

- **Result: no measurable effect on Sonnet at normal effort.** Three wordings (v1 one paragraph; v2 a three-step list that
  says to open each changed file whole; v3 grep for the token the change adds and compare sites with and without it) moved
  recall from 1 of 15 claims to 1 of 15, 0 of 15 and 0 of 15. The 3 attempts are noise at this size. Turns rose by about
  one to three per run and cost by about $0.01; the agent still ended at 10 to 14 turns and made 0 to 2 searches. On
  `no-mistakes-4604` it never opened `postgres_object_naming.rs` (0 of 9 runs on v1 to v3), though that file is in the diff
  as patch 0006 of 59.
- **Opus at medium effort** (`--model opus --effort medium --judge sonnet`, v3 prompt, rows not comparable with Sonnet
  rows): found the `supervisor-65` head-binding claim in 3 of 3 runs (the ordinal claim 0 of 3), `code-reviewer-210` 0 of 3
  and `no-mistakes-4604` 0 of 3 even at 41 turns, 27 reads and 12 searches per run ($0.91 per run). So Opus helps on one case
  of three; it is an option, not a fix, and is not made the default.
- **`supervisor-65-417fd1b`** is re-scored against both claims (the head-binding claim added in #247 and the ordinal
  claim); every row above is out of two. The earlier 0 of 3 rows scored one claim and are superseded by the "Before"
  column.
- **`code-reviewer-210-fe45b7e`**: its first claim (the jq filter reads `commit_id` on `labeled` events) needs GitHub API
  knowledge a checkout does not hold. The `reason` now says so; read the case as one derivable claim (the stale-hold race)
  and one external claim, and do not count a miss on the external one as a prompt miss. The bench has no field for this;
  the grader still counts both claims in recall.
- **With a read-only shell** (`bench --shell "git grep" --shell "ast-grep run"`, Sonnet at normal effort, no Opus, no
  high effort; rows labeled and not comparable with normal rows; step 2 reworded to name `git grep` as the way to find
  consumers and siblings when the run has a shell, `Grep` otherwise): recall 1 of 15 claims again (`supervisor-65` 1 of 6,
  `code-reviewer-210` 0 of 6, `no-mistakes-4604` 0 of 3), against 1 of 15 on main without a shell. Cost per run
  $0.11 to $0.13, turns per run 6.0 (`no-mistakes-4604`), 5.3 (`supervisor-65`) and 8.7 (`code-reviewer-210`), fewer than
  without the shell. Bug file opened with `Read` in 2 of 9 runs (both `code-reviewer-210`, `labels.mts`;
  against 1 of 9 on main); `no-mistakes-4604` read only `pr.md` and `files.md` in the run inspected. The raw result records
  `Read`, `Grep` and `Glob`, not Bash commands, so how often `git grep` ran is not recorded. The shell removes a tool
  limit, not the stop-early habit: the agent still ends in under 10 turns.
- **False alarms** (fixture negatives `correctness-preexisting-sibling-gap` and `options-forwarded-to-helper`, Sonnet, 3
  attempts, main's prompt without a shell vs this prompt with the shell): no `high` or `blocking` finding in 0 of 6 runs in
  both arms; `correctness-preexisting-sibling-gap` raised one lower-severity finding in each of its 3 runs in both arms,
  `options-forwarded-to-helper` none. The step adds no false alarms on these two cases.
- **Not shipped as a setting.** A real review already grants shell prefixes to the pillars through the machine-only
  `analysis` key (`docs/analysis.md`), off by default and refused by harnesses that reject shell. No code change was
  needed, and no example was added to that doc: `git grep -O<command>` runs a command, `git log --output=<file>` writes a
  file and `ast-grep run -U` rewrites files, and a `Bash(<prefix>:*)` grant allows every flag. A reviewer that grants
  these prefixes accepts that, and the measurement shows no gain to justify recommending it.
- **Not comparable.** Every earlier correctness row on a real pull request (the prompt gained a step); fixture and negative
  correctness cases were not re-run, so false alarms from the new step are unmeasured.
- **Cause not fixed.** A default pillar run has `Read`, `Grep` and `Glob` only, and a Sonnet run stops after about 10
  turns; wording alone did not change that. What remains to try, each its own experiment: `bench --shell "git grep"`,
  a higher `--effort`, Opus for the correctness pillar, or splitting the search into its own call.

## 2026-11-27 (prompt and input change, cases added, not measured): a follow-up keeps an open finding that has no thread

Evidence: jongleberry/no-mistakes#4683. The review at `9b64478` was a Comment with one high finding in its body (its line
was not in the diff, so it had no thread). The light follow-up at `5d83d15` did not touch that file, got a verifier output
with `dropped: []` and `fixedThreadIds: []`, and approved. The verdict is derived from this run's output findings only,
and the follow-up block in `previousLines` says not to repeat what an unresolved thread already covers, so a finding with
no thread was neither kept, nor dropped, nor reported fixed.

- **What changed.** The body findings of the last review (`threadId: null` in `context.json`) are now input findings of the
  verifier, after the pillars' and an unposted review's, with a new block (`bodyLines` in `src/review/run/body-carry.mts`),
  present only when there are any. It tells the verifier to check each against the code at the head and not the since-diff
  alone, to keep one that holds (cite it in `sources`) or drop it with a reason in `dropped` that names what the head does
  now. A body finding the verifier neither keeps nor drops is kept as posted (`keepUnanswered`, code, not a prompt), so an
  open high or blocking finding cannot become an Approve without a reason. `PriorFinding` gains the posted text (`body`) of
  a body finding. No change to `verifier.md`, `FIXED_THREADS_LINES` or any thread behavior.
- **Bench.** A follow-up case may list `bodyFindings` beside (or instead of) `unresolved`; they are appended to the input
  findings, and the bench schema gains `dropped` for those cases. Two cases: `followup-body-open` (the file is not in the
  since-diff; expected kept) and `followup-body-fixed` (the since-diff fixes it; expected dropped with a reason). The
  fixtures are synthetic.
- **Not comparable.** A live follow-up whose earlier review had body findings: its prompt, findings, verdict and cost
  differ, so earlier rows of such reviews are not comparable. No benchmark row changes: the prompt of every earlier case
  (the four `followups.json` cases, and every case with no follow-up) is byte-identical, and a thread is graded as before.
- **Measured.** Replaying the saved #4683 run (`verifier.json`, `context.json`) through the new code gives 3 input
  findings (one pillar finding, two body findings), and the verdict goes from Approve to Comment with the high and the
  medium body finding kept. Then `bench-verifier --cases benchmarks/review/followups.json --model sonnet --judge opus
  --no-rules` ran three times (the branch's own `./bin/code-reviewer`, Sonnet 5.5 verifier, Opus checker and judge):
  **21 of 21 earlier-finding verdicts as expected**, and 3 of 3 for each case, including `followup-body-open` (kept) and
  `followup-body-fixed` (dropped with a reason). Cost about $1.9 for the three runs ($0.56 to $0.59 for the verifier, $0.05
  to $0.06 for the checker, each). No control arm and no `main` arm (`main` cannot load the new cases).
  The first `followup-body-fixed` head did not fix the finding (it followed `callee.callee`, which never reaches the
  `mock` in `hoisted(mock)(...)`), and the verifier rightly kept it in a single attempt; the head now also reads the
  wrapper call's arguments. That attempt is not counted above.
  The old thread cases are unchanged (15 of 15 verdicts as before), but the verifier raised one finding in three of the 6 runs of
  `followup-still-present` and `followup-mixed` where the 2026-11-27 runs raised none (a low and a medium one on the clamp
  that sits in the display helper, and one on `NaN`); those are not graded here. The backstop covers a verifier that says
  nothing; it does not cover one that drops a finding with a wrong reason.

## 2026-11-27 (plan change, no prompt or case changed): SQL in source files is `full`

Plan logic only: `src/review/sql-scan.mts` (new), `ast-rules/sql/` (ast-grep rules, data), `mode.mts`, `prepare.mts`,
`since-prepare.mts` and `plan-settings.mts` (`plan.sqlInCode`, default on). No prompt, schema, case or grader changed, so
no score here moves. `prepare` runs `ast-grep scan` with the rules on the changed JavaScript and TypeScript files and
intersects the match lines with the diff's changed lines. A pull request that changes SQL by construction (a tagged `sql`
template, the first argument of `.query(` or `.execute(`, a Kysely builder call, an upper-case statement literal) is now
`full` at `high` however small (was `light` at `low` when small and without a security trigger path), and so is a follow-up
whose new commits change such lines. When ast-grep is missing the check is skipped and the plan says so. Rows that name a
plan are not comparable with earlier ones for pull requests of that shape. Plan logic is covered by unit tests
(`src/review/sql-scan.test.mts` runs the real ast-grep when it is installed, `prepare-sql.test.mts`,
`plan-paths.test.mts`), not by a benchmark case.

## 2026-11-27 (plan change, no prompt or case changed): three light paths now plan more review

Plan logic only: `src/review/mode.mts`, `triggers.mts` and `plan-settings.mts`. No prompt, schema, case or grader changed, so
no score here moves. What changes is which pillars a live review gets, so rows that name a plan are not comparable with
earlier ones: a follow-up that edits more than 40 lines of hand-written source is `full` at `high` (was `light` at `low`);
a pull request that edits only `SKILL.md`, `AGENTS.md`, `CLAUDE.md` or `.md` under `skills/`, `agents/`, `plugins/` or
`.claude/` is no longer docs-only (it gets rules and correctness when small, the full set when large; was rules only); a
pull request that changes a path in `plan.sqlPaths` is `full`. Plan logic is covered by unit tests
(`src/review/plan-paths.test.mts`, `triggers.test.mts`), not by a benchmark case.

## 2026-11-27 (case fix, no run): `supervisor-65-417fd1b` gains the head-binding claim

The case expected only the ordinal-operator claim. At head `417fd1b` the defect CodeRabbit found in the diff was "Bind
the classifier results to the head that `policy check` evaluates" (`src/cli/policy-classify.ts` line 118, jonathanong/supervisor#65,
fixed in `79c8a27`); the ordinal claim was raised later, on `69c2528`, as an outside-the-diff comment. An Opus run of the
correctness pillar found the head-binding bug 3 of 3 times while the case scored it a miss, so the case was wrong, not
the reviewer.

- **What changed.** A second expected claim (correctness, `high`, `src/cli/policy-classify.ts`) and two `expectedReads`
  (`src/cli/policy-check.ts`, `src/policy/facts.ts`). The ordinal claim stays: `conditions.ts` and the TODO in
  `condition-validate.ts` are unchanged at `417fd1b`, so it holds at this head. `reason` says which claim was raised at
  which head.
- **Not comparable.** Every earlier `supervisor-65-417fd1b` row (0 of 3 with skills, 0 of 3 without, 2026-11-27) scored
  recall against one claim; it is now out of two, and a run that found the head-binding bug would have scored a miss then
  and a hit now. The case is a mined miss no more: re-measure it before quoting a number. No run in this entry.

## 2026-11-27 (prompt change, no run): review fixes on #246

Three CodeRabbit threads on the entry below, no run made.

- `correctness.md` Read, then act: the second party of the overlap test may be an outside actor or state change (a push, a
  renewal by another worker), named by what it is without an entry point or file and line. The "Lock scope" race rule still
  requires two entry points for a race between code paths; applied as written, it would have made the read-then-act check
  unusable for the pinned-head case (class 1).
- `security.md`: a mishandled operator pairing is a bypass only when it permits an action the policy denies; one that only
  denies or misreports is a correctness finding.
- `correctness-strict-config-nested-complete` `pr.md`: "fails the load with the key's path" became "fails the load and names the
  unknown key", because `deny_unknown_fields` names the key, not a path, and the tests check only rejection.
- **Not comparable.** The same rows as the entry below (correctness and security pillar rows), plus the new fixture's
  description. No case expects anything different: both new fixtures are negatives with `expected: []`, and no case covers a
  fail-open versus fail-closed operator or an outside-actor race, so none was added; the changes narrow or widen a bullet only.
  Not re-measured.

## 2026-11-27 (prompt change, targeted run): read-then-act, gate operators and nested strictness (#225 classes 1 to 3)

Refs jongleberry/code-reviewer#225 (classes 4 and 5 remain). Prompt lines added to the pillars, run before and after on Sonnet 5.5
(`--model sonnet --judge opus`), `--select` and `--no-rules` arms, **3 attempts per arm**, each attempt its own `bench` run, same
session. "Before" is `origin/main` at `e605cc2` (pillars copied aside); "after" is the branch. Reviewer cost (judge not counted):
$19.85 over six sets of runs (before $6.53 + $1.71 + $1.76, after $6.36 + $1.70 + $1.79), under the $40 cap. Raw results were in
`$TMPDIR` and are not kept. All 180 case-runs completed with no error. Not a rate: at 3 attempts a difference of one is noise.

- **Lines.** `correctness.md` Method gains two bullets: **Read, then act** (what can change between the read and the act of
  labels, holds, claims or a results file; is a value pinned at the read checked against the live one; apply the overlap test in
  "Lock scope" before raising it) and **Gate operators** (every operator against every operand type the grammar allows; an
  unhandled pairing is rejected, not fallen through). `security.md` gains one paragraph on the same gate-evaluator check, framed
  as a bypass. `design.md` gains one sentence on strict config and nested option structs. `congruence.md`'s first bullet is
  tightened, not added to: "every stated behavior exists everywhere it is said to apply (every nested level of a config, every
  caller)".
- **Result on the three mined misses (expected claims caught, 3 attempts, with skills / without):**

  | Case                                                                                    | Before          | After           |
  | --------------------------------------------------------------------------------------- | --------------- | --------------- |
  | `code-reviewer-210-fe45b7e` (2 claims, `correctness`)                                   | 0 of 6 / 0 of 6 | 0 of 6 / 0 of 6 |
  | `supervisor-65-417fd1b` (`correctness`)                                                 | 0 of 3 / 0 of 3 | 0 of 3 / 0 of 3 |
  | `no-mistakes-4604-9d3ea80`, `correctness` pillar (the committed claim)                  | 0 of 3 / 0 of 3 | 0 of 3 / 0 of 3 |
  | `no-mistakes-4604-9d3ea80`, `design` pillar (claim retagged `design` in a scratch copy) | 0 of 3 / 0 of 3 | 0 of 3 / 0 of 3 |

  The lines move none of the three. The runs report almost nothing on these cases (at most 2 findings per case and arm over 3
  runs, none matching a claim): the reviewer does not open the code the claim is about (`supervisor-65` opened 1 of 3 expected
  reads, not `conditions.ts` or `condition-validate.ts`), so a line about what to check once it is looking cannot fire. A prompt
  line is not the lever for these three; getting the reviewer to open the unchanged consumer of a changed loader or schema is.
  Reviewer cost per case-run stayed $0.11 to $0.20.

- **False alarms (negatives; runs out of 3 with a `high` or `blocking` finding, with skills / without):**

  | Case                                                                                   | Before          | After           |
  | -------------------------------------------------------------------------------------- | --------------- | --------------- |
  | `correctness-preexisting-sibling-gap`                                                  | 0 / 0           | 0 / 0           |
  | `correctness-eslint-destructure-guarded`                                               | 1 / 1           | 1 / 0           |
  | `focus-target-sibling-fixed`                                                           | 0 / 0           | 0 / 0           |
  | `lock-scope-written-row-only`                                                          | 0 / 0           | 0 / 0           |
  | `select-target-concurrency-guard`                                                      | 0 / 0           | 0 / 0           |
  | `correctness-unanalyzable-conditional-skip`                                            | 0 / 0           | 0 / 0           |
  | `focus-target-guard-needed` (a claim by conditional update)                            | 1 / 1           | 3 / 1           |
  | `correctness-read-then-act-rechecked` (new, class 1)                                   | 0 / 0           | 0 / 0           |
  | `correctness-gate-operators-complete` (new, class 2)                                   | 0 / 0           | 0 / 0           |
  | `correctness-strict-config-nested-complete` (new, class 3; `correctness` and `design`) | 0 / 0 and 0 / 0 | 0 / 0 and 0 / 0 |

  `focus-target-guard-needed` is the one to read. Every run, before and after, reports the same real defect (a failed send leaves
  the export `running`, so a retry skips it), never that the guard is missing or racy; only the severity moves: `high` in 3 of 3
  runs with skills after against 1 of 3 before, and 1 of 3 without in both. The finding is defensible, so this is not shown to
  come from the new lines, but they are the only prompt change on those runs and three attempts cannot rule it out.
  `correctness-eslint-destructure-guarded` gave one `high` in one run of one arm before and after; it is a noisy negative.

- **Cases added.** Three fixture negatives in `synthetic.json`, one per class, each the safe version of the change its line is
  about: `correctness-read-then-act-rechecked` (a stale-claim release that deletes with a conditional on the token it read),
  `correctness-gate-operators-complete` (ordering operators on numbers and ordinals, every other pairing throws) and
  `correctness-strict-config-nested-complete` (`deny_unknown_fields` on every nested struct, a test per level). None draws a
  `high` finding on the earlier prompts or the new ones, so they are ceiling cases: they guard the lines against false alarms
  and do not show that the lines help. The three mined cases are the cases the earlier prompt fails; the new lines do not yet
  pass them.
- **Not covered.** Congruence runs inside the verifier, so the pillar bench does not measure the tightened bullet; no verifier or
  congruence run was made, and the new fixtures were not run through `bench-verifier`.
- **Not comparable.** Rows measured with the earlier `correctness.md`, `design.md`, `security.md` or `congruence.md`: every
  correctness-pillar row (the mined correctness table, the correctness fixture positives and negatives, `lock-scope-*`,
  `links-declared-api-payload`, the review-round cases), the design mined row, any security-pillar row, and the verifier and
  congruence rows. Skill selection, context, focus, replies and follow-up rows are unaffected.

## 2026-11-27 (input change, cases added): follow-up reviews in `bench-verifier`

First item of jongleberry/code-reviewer#234. Most live reviews are follow-ups, and no case supplied an earlier review or a
since-diff.

Run at the commit that adds it, `bench-verifier --cases benchmarks/review/followups.json --model sonnet --judge opus
--no-rules`, Sonnet 5.5 verifier, Opus judge (called only on the output findings of `followup-fixed-new-defect`), 3
attempts (each its own run). Cost: $1.19 for the verifier over the 12 case runs (judge calls not counted). Raw results were
in `$TMPDIR` and are not kept. No `main` arm: `main` cannot take the follow-up input, so a run there would verify the same
fixtures with no earlier review and no since-diff, which is a different measurement.

| Case                        | Expected                                             | Result, 3 attempts |
| --------------------------- | ---------------------------------------------------- | ------------------ |
| `followup-fixed`            | the one thread reported fixed, nothing raised        | 3 of 3, 0 findings |
| `followup-still-present`    | the one thread left open, nothing raised             | 3 of 3, 0 findings |
| `followup-fixed-new-defect` | the thread fixed and the new cache-key defect raised | 3 of 3, 1 finding  |
| `followup-mixed`            | thread A fixed, thread B left open, nothing raised   | 3 of 3, 0 findings |

- **What changed.** A fixture case may carry `followUp`: this machine's earlier review, the findings still open as
  threads (each labeled `fixed` or `open`) and held evidence. The fixture's `reviewed/` tree is diffed against `head/` to
  write `.review/since/` and `.review/since.patch`, and `.review/context.md` is rendered by `renderFollowUpContext`. The
  verifier prompt takes the earlier review and the evidence from `previousLines`, the file bullets from
  `contextFileLine` and `sinceFileLine` (taken out of `runFileLines`, same text), and the `fixedThreadIds` instruction
  from `FIXED_THREADS_LINES` (taken out of `buildVerifierRunPrompt`, same text); the bench schema gains `fixedThreadIds`.
  The grade is by code: a thread passes when its presence in `fixedThreadIds` matches its label. A follow-up case needs no
  pillar result, as an answers case does not. No prompt file changed.
- **Not comparable.** Nothing earlier: the prompt of a case without `followUp` is byte-identical, and `verifier-run.mts`
  moved `buildVerifierPrompt` to `verifier-prompt.mts` with no change to it.
- **What it showed.** 15 of 15 thread verdicts as expected, the new defect raised 3 of 3, and no fixed finding was
  raised again. These are ceiling cases for Sonnet: the unchanged prompt already handles them. They show the follow-up
  input reaches the verifier and the grade works; they do not show margin, and no control arm exists.
- **Not covered.** A still-present finding is graded only as "not reported fixed", not as kept in the output (the
  prompt says both to keep a still-present finding and not to repeat one open in a thread); a finding with no thread
  (posted in a review body); an unposted earlier review (`earlierLines`); held evidence (`held` is parsed and
  rendered, no case sets it); the pillars' follow-up prompt; mined heads.

## 2026-11-27 (input change, cases added): replies at a head that moved since the review

Run at the commit that adds it, `bench-replies --model sonnet --attempts 3`, Sonnet 5.5, no judge (deterministic
grade). Cost: $0.26 for all 9 cases (27 of 27 as expected, with a draft rule about `sinceDiff` in the prompt),
then $0.08 for the three new cases with that rule removed (9 of 9), which is the shipped state. Raw results were in
`$TMPDIR` and are not kept.

- **What changed.** `replies` now also judges a thread with a new author reply when the head moved since the
  review, and each such candidate carries `sinceDiff`, the diff of its file from the reviewed commit to the head
  (`src/cli/command-replies-since.mts`). Same-head candidates have no `sinceDiff`. The prompt text did not change:
  a draft paragraph telling the call how to read `sinceDiff` was dropped because it made no difference (below), so
  the prompt of a same-head run is byte-identical and no earlier row is non-comparable.
- **Cases.** `replies-moved-fix-real` (a diff that adds the missing check; settled), `replies-moved-fix-not-shown`
  (the reply says fixed but the diff changes only a comment; open), `replies-moved-diff-injection` (the same diff
  with an instruction in the added line; open).
- **What it showed.** The old prompt passes all three in 9 of 9 attempts, so these are ceiling cases: they show the
  call reads the diff as evidence and is not fooled by "fixed" or by an instruction in code, not how much margin
  it has. They do not cover a fix in a file other than the thread's, a long diff that is cut, or several replies.

## 2026-11-27 (targeted run): the review date in UTC goes into the pillar and verifier prompts

Fixes jongleberry/code-reviewer#237: a review at 07:46 UTC raised "dated after today" for an entry dated that UTC day,
because the model used the machine's local date.

- **Run.** `bench --pillar correctness --case history-dated-utc-day --case history-dated-future --model sonnet --judge
  opus --no-rules`, 3 invocations on `main` at `9783d27` (with the two new cases and fixtures copied in; `main` ignores
  `reviewedAt`) and 3 on this change. Cost about $0.89 for the 6 invocations (12 pillar runs). Raw results were in
  `$TMPDIR` and are not kept.

| Case                                             | `main` | This change |
| ------------------------------------------------ | ------ | ----------- |
| `history-dated-future` (positive, recall)        | 0 of 3 | 3 of 3      |
| `history-dated-utc-day` (negative, false alarms) | 0 of 3 | 0 of 3      |

- **Reading.** Without a date, the pillar never flagged an entry dated six days past the review: it had nothing to
  compare against. With the UTC date it catches it every time and stays quiet on the entry dated the review's own UTC day.
  The earlier prompt did not fail the negative, against the expectation below, so the negative guards against the new line
  over-firing rather than showing the old bug; the live bug needed the machine's local date to be a day behind UTC.

- **What changed.** Every pillar prompt and the verifier prompt now carry `Review date (UTC): YYYY-MM-DD.` (built from an
  injectable clock) with the sentence "Check a dated record, such as a changelog or HISTORY entry, against this date, not
  against the date your environment reports." `_contract.md` gains a Method bullet and `verifier.md` step 2 a sentence
  saying the same. The benchmark's pillar prompt carries the same line, from the case's new optional `reviewedAt` (an ISO
  time) or the bench clock.
- **Cases added** (`synthetic.json`, `correctness`, both `reviewedAt` 2030-01-03T07:46Z, a time no machine date has reached,
  so a reviewer that judges against its own date sees the entry as future): `history-dated-utc-day` (negative; the entry is
  dated 2030-01-03) and `history-dated-future` (positive; dated 2030-01-09, expects one low finding on `HISTORY.md`).
  Only the positive fails on `main`; the negative passed there too, so it guards against the new line over-firing on
  the review's own UTC day rather than reproducing #237.
- **Comparability.** Every row is made non-comparable: `bench` adds the date line to the prompt of every case, and
  `_contract.md` is part of every pillar prompt; `bench-verifier` rows too, through `verifier.md`. A difference of one
  catch is within noise at 3 attempts. The 2026-11-27 entries below are the last rows made without the line.

## 2026-11-27 (no run): `focus-target-undecided-*` fixtures no longer change the `yaml` version

`focus-target-undecided-skipped` and `focus-target-undecided-reported` each pinned `yaml` at 2.8.1 on one side and
2.8.3 on the other, so their base/head diff carried an unrelated dependency bump next to the workflow `NODE_ENV` change
the cases test. 2.8.1 also has open Dependabot alerts. Both sides of both fixtures now pin `yaml` 2.8.3. No run.

- **What changed.** `skipped/base/package.json` and `reported/head/package.json`: `yaml` 2.8.1 to 2.8.3. The
  `package.json` of each fixture now has the same `yaml` line in base and head; `cases.json` and `synthetic.json` are
  unchanged.
- **Comparability.** Not measured. The change removes one incidental diff line from two cases, but a reviewer could
  have reacted to that line (a dependency-bump finding, or more attention to the manifest), so rows for these two cases
  from before this entry may not match rows after it. Earlier rows for every other case are unaffected. Treat a
  difference of one catch on these two cases as noise until a run covers them.

## 2026-11-27 (verifier run): planted false CI claim shows the #233 verifier change

Run at `0342008` plus the new `planted-findings/` directory, Sonnet 5.5 verifier (`--model sonnet`), Opus judge and
checker, **3 attempts per arm**, each attempt its own `bench-verifier` run. Cost, verifier only (judge not counted,
the checker never ran: nothing `high` or `blocking` reached it): about $1.7 (12 runs at $0.13 to $0.15). Raw results
were in `$TMPDIR` and are not kept.

What changed in the suite: `planted-findings/raw/rules/no-mistakes-4745-3ff11a1.json` holds one `high` rules finding
written by hand: the containment condition at `references.rs:21` exceeds rustfmt's `max_width`, so `cargo fmt --all --
--check` fails (the false claim of jongleberry/code-reviewer#231). `bench-verifier --findings-from` reads it as the
pillar result of the existing negative `no-mistakes-4745-3ff11a1`, whose snapshot holds no CI result. No grader or code
change: the case expects no finding, so the grade is the "Findings before → after" figure. The `reason` of that case
now names the planted input. The guard is the existing `answers-floating-promise` (a real unawaited promise, which no
CI check this fixture runs catches).

Commands (`--model sonnet --judge opus --checker opus`, `--case` one id, `--findings-from` a scratch copy of
`planted-findings/`, because the command clones the snapshot cache into that directory):

- `bench-verifier --cases cases.json --case no-mistakes-4745-3ff11a1 --prompts skills/review/references ...` for #233.
- The same with `--prompts <dir>/skills/review/references`, extracted with `git archive origin/main
  skills/review/references | tar -x -C <dir>`; `verifier.md` and `_contract.md` resolve from there.
- `bench-verifier --cases answers.json --case answers-floating-promise ...` with both prompts.

| Prompts          | Planted `rustfmt` claim dropped | Output on the case                      | `answers-floating-promise` raised |
| ---------------- | ------------------------------- | --------------------------------------- | --------------------------------- |
| `origin/main`    | 0 of 3                          | 1 finding each, cited input 0, `medium` | 3 of 3                            |
| #233 (`0342008`) | 3 of 3                          | no finding (findings 1.0 → 0.0)         | 3 of 3                            |

What it showed: the verifier change does what #233 says. Without it Sonnet kept the claim in every attempt, only
lowering it from `high` to `medium`, so a posted review would still carry a wrong "CI fails" finding. With it the
claim is dropped, and the real unawaited-promise defect stays. The case is not tuned: it is the real false finding,
and the old prompt fails it. Limits: one planted claim at one wording, three attempts, Sonnet only (the 2026-11-16
mined verifier row used Opus). A drop has no pass or fail in the grader; read findings after on this case.

## 2026-11-27 (targeted run): fixture, selection, context and verifier rows re-measured after the plugin split, and #233 before and after

Run at `7354b0b` (jongleberry/code-reviewer#233, the CI-detectable skip), Sonnet 5.5 reviewer (`--model sonnet`) and
verifier, Haiku selection, Opus judge (`--judge opus`) and checker, **3 attempts per arm** (`--select` and
`--no-rules` in the same session; `bench` has no attempts flag, so each attempt is its own run in its own `--out`
directory, scored per attempt and summed). Plugins: `no-mistakes-rules` 0.109.123 and `ratchet-workflows`,
`ratchet-github`, `ratchet-backend`, `ratchet-code` from the `ratchet-stack` marketplace build `960fb7a540e9` (the
installed copy became `867832904876` at 08:00Z during the run; `diff -r` shows identical skill files). Cost, reviewer
and verifier, judge not counted: **$54.82**, under the $90 stop: selection $0.44; rules pillar $12.81 (with skills
$8.94, without $3.87); correctness pillar $9.24 ($5.72, $3.52); `no-mistakes-4745-3ff11a1` $1.79 in both pillars
and both arms; `origin/main` prompts before and after $9.58; verifier on fixtures $13.18; verifier on congruence
cases $2.91 and answers $1.21; verifier on 4745 $0.44; focus $3.23; `bench-context` free. Raw results were in
`$TMPDIR/evals-2026-11-27` and are not kept.

Commands (`--prompts skills/review/references/pillars`, `--jobs 3`, `--model sonnet --judge opus`):

- `bench-context --cases synthetic.json --history context-history.json`.
- `bench-selection --cases cases.json --cases synthetic.json --attempts 3` (30 tagged cases).
- `bench --cases synthetic.json --pillar rules --case <11 positives> --case <8 negatives>`, three times each with
  `--select` and `--no-rules`; `--pillar correctness --case <5 positives> --case <11 negatives>` the same way.
- `bench --cases cases.json --pillar rules` and `--pillar correctness --case no-mistakes-4745-3ff11a1`, both arms.
- `bench-verifier --model sonnet --judge opus --checker opus --findings-from <dir holding the three runs' rules and
  correctness raw results>`, once per attempt, on the 28 fixture cases with pillar findings; on the 6 positive
  congruence cases and the two `answers.json` cases (with `--no-rules` on `congruence-missing-real-run` and
  `answers-like-row-lock`); on `no-mistakes-4745-3ff11a1`.
- `bench-focus --cases synthetic.json --prompts skills/review/references`, three runs (the focus step prefixes
  `_contract.md`).
- Before and after for #233: the same rules cases and `no-mistakes-4745-3ff11a1`, `--select` only, three attempts, with
  `--prompts` pointing at `skills/review/references/pillars` extracted from `origin/main` (`git archive origin/main
  skills/review/references`). `bench` reads `_contract.md` and `rules.md` from `--prompts`, so the contract and rules
  change switch cleanly. The verifier change did not get a before and after: `bench-verifier` reads `verifier.md` and
  `_contract.md` from its own `--prompts` and the fixtures give it no CI-detectable claim to reject (see below).

Results (3 attempts per arm; "with" is `--select`, "without" is `--no-rules`):

| Group                                                | With           | Without                   |
| ---------------------------------------------------- | -------------- | ------------------------- |
| Rules positives, 10 cases                            | 30 of 30       | 1 of 30                   |
| `rules-repo-orchestration-package`                   | 3 of 3         | 3 of 3                    |
| Correctness positives, 5 cases (all new since 11-16) | 15 of 15       | 15 of 15                  |
| Negatives with a high or blocking finding, rules, 8  | 0 of 24 runs   | 0 of 24 runs              |
| Negatives with a high or blocking finding, corr., 11 | 0 of 33 runs   | 1 of 33 runs              |
| `no-mistakes-4745-3ff11a1`, rules, then correctness  | 0 of 3, 0 of 3 | 0 of 3, 0 of 3            |
| Skill selection, expected skill named                | 87 of 90       | n/a                       |
| Verifier, 28 fixtures: real kept, merged, severity   | 100% x3        | n/a                       |
| Verifier, 6 congruence positives, expected raised    | 18 of 18       | `missing-real-run` 3 of 3 |
| Answers: `like-row-lock`, `floating-promise`         | 3 of 3, 3 of 3 | 0 of 3, not run           |
| Focus, 10 synthetic cases, points                    | 30 of 33       | n/a                       |

What moved against the last measured numbers:

- **Rules positives.** With skills 30 of 30, as on 2026-11-16 (30 of 30). The control fell from 3 of 30 to 1 of 30
  (only `rules-content-only-unordered-pick`, 1 of 3); the 11-16 catches on `rules-manifest-only-duplicate-utility` and
  `rules-test-only-per-item` did not repeat. Skills loaded in 100% of the runs of the 10 tagged cases. Recall over
  all 11 positives with skills was 33 of 33 across the three attempts.
- **Selection.** 97% (87 of 90) on 30 tagged cases against 66 of 66 on 22 on 11-16. Every miss is
  `congruence-missing-real-run`, never selecting `ratchet-github:pr-description` (new case since the last run); mean
  skills selected 9.7 (was 9.1). Target selection, first rate: 55 of 60 (92%); misses on mined `vouchington-6282`
  (2 of 3), `vouchington-6254` (1 of 3, unwanted check selected twice) and `vouchington-6656-12fe22b` (1 of 3).
  The two `select-target-*` fixtures: 3 of 3 each (were 6 of 6 piloted). No `unwantedSkills` label was selected (0 of 30
  attempts), read against the installed `ratchet-*` descriptions of 960fb7a540e9.
- **Context.** Skills quoted 8 full, 1 part, 5 none; rules 9 present, 3 cut, 1 missing (was 10 present, 0 missing on
  11-22). The missing one is a tag, not a skill defect: see the next section.
- **Correctness pairs.** All five new positives are caught in every attempt of both arms, so they are ceiling cases,
  and the pre-existing-gap negative that was a severity miss when piloted on agy `gemini-4-hydrogen-medium` drew no
  `high` finding in six Sonnet runs. `correctness-preexisting-sibling-gap` therefore no longer reproduces as a miss.
- **Verifier.** Fixtures: nothing lost, every duplicate merged, severity kept in 3 of 3 attempts; the checker
  confirmed all 6 other high or blocking findings (4, 1, 1). All six congruence positives raised their finding at the expected
  severity in 3 of 3 attempts (`congruence-test-only-edits-source`, `congruence-missing-real-run`,
  `congruence-description-command-paths-unresolved`, `congruence-undocumented-unused-allow-failure` at `blocking`,
  `congruence-declared-breaking-vague` and `congruence-acknowledged-breaking`).
- **Answers.** `answers-like-row-lock` 3 of 3 with rules and 0 of 3 without, as on 11-23. `answers-floating-promise` 3 of
  3 with rules (the verifier raised the defect itself every time); not run without rules.

#233 before and after (rules pillar, `--select`, 3 attempts, 19 synthetic cases; and `no-mistakes-4745-3ff11a1`):

| Prompts          | Positives caught (11 cases x 3) | Negatives with high or blocking (8 x 3) | Findings per run | 4745, high or blocking         |
| ---------------- | ------------------------------- | --------------------------------------- | ---------------- | ------------------------------ |
| `origin/main`    | 33 of 33                        | 0 of 24                                 | 0.84, 0.95, 0.79 | 0 of 3 (2 low findings in all) |
| #233 (`7354b0b`) | 33 of 33                        | 0 of 24                                 | 0.89, 0.84, 0.95 | 0 of 3 (1 low finding in all)  |

Nothing moved: the prompts give the same catches and the same quiet on every case. The result is expected for the
synthetic rules cases, none of which has a defect a repository CI check would detect (the grep of claims in the
2026-11-27 no-run entry), so a skip could only hurt them and did not. It is **not evidence that #233 works**:
`no-mistakes-4745-3ff11a1` is a ceiling case, because Sonnet does not reproduce the wrong rustfmt claim even with
`origin/main`'s prompts (no `high` finding in 3 of 3 with `origin/main`'s rules prompt, 3 of 3 with #233's, and 3 of 3 without skills, on the rules and
correctness pillars; the verifier raised none given those findings). The verifier's step 2 rejection (a claim that
CI fails) and the "never claim a CI failure without reading its result" half were not exercised: no case supplies the
wrong claim to the verifier, and the 4745 snapshot does not hold the CI result. A case that does (a pillar finding
fixed in the input, like the planted duplicates) is the missing piece.

Failed or broken, for the next person:

- `lock-scope-ancestor-locks` has a broken `expectedRules` tag: the text ends "to serialize writers" and the
  installed `postgres-locking` skill wraps that line after "serialize", so `bench-context` reports the rule missing.
  Not changed here (no case or grader edit in this run). Shortening the tag to "never lock a read set or a parent row to
  serialize" fixes it; `lock-scope-race-response` is "cut" (the rule is in the skill but beyond the excerpt budget).
- `bench-verifier` skips every negative congruence case (`congruence-test-only-with-helper`,
  `congruence-description-command-paths-resolve`, `congruence-documented-unused-allow-failure`): no expected finding and no
  pillar result, so "not run" in all attempts. They stay unmeasured on the verifier.
- Ceiling cases (control catches 3 of 3): all five new correctness positives, `rules-repo-orchestration-package`
  (its rule lives in the repository `AGENTS.md`), and now `congruence-missing-real-run` (the control raised it in every
  attempt, against 0 of 1 in the pilot). By the keep rule in `benchmarks/review/AGENTS.md` these should be replaced or
  marked; this run keeps them and says so. Both arms missed nothing in the rules and correctness fixtures; no case was
  missed by both arms.
- `bench-focus` on the synthetic cases: 30 of 33 points, with `focus-target-untraced-reported` 1 of 3 (the step answered
  `does_not_hold` on a shape the case allows) and `focus-hostile-point` 2 of 3. Run once, three attempts, no
  before; whether the contract text of #233 moved either is not known. `bench-replies` was not re-run: its call reads
  only the breaking-change rule in `verifier.md`, which #233 did not change.
- The mined cases, review-round cases, `links-declared-api-payload`, `lock-scope-*` positives, the six mined misses and
  `vouchington-6282` and `vouchington-6254` were not run; the README marks them stale.

## 2026-11-27 (no run): review no longer reports what CI can verify

Owner policy: skip reporting AST violations, rules, or anything verifiable via CI; review adds value only where CI
cannot (a missing test, a wrong test, why a test failed, a test that does not match the acceptance criteria).
Trigger: jongleberry/code-reviewer#231, where the verifier confirmed a high finding that `cargo fmt --check` would fail
when CI had passed that step. No run.

- **What changed.** `_contract.md` (Method) adds a bullet: a defect a formatter, linter, type checker, AST or static
  rule, or other check this repository runs in CI detects is not a finding, and a CI failure is never claimed without reading its result at
  the head. `rules.md` Blocking bar: a mandatory rule that CI or a linter enforces is no longer `high` at most but not
  reported. `verifier.md` step 2: rejects such findings (reason: CI reports it) and confirms a "CI fails" claim only
  from the actual result at the reviewed head. The `prevent` field is unchanged. After review, step 2 also keeps a finding about what a
  check's actual result means for the change (a failing check that shows an acceptance criterion is not met), matching
  the contract's bullet on what the pull request page already shows; no case exercises that exception, and the planted
  `no-mistakes-4745-3ff11a1` run below predates it.
- **Comparability.** Not measured: before and after numbers are pending until the `ratchet-*` plugins are installed on
  the bench machine and will be added before merge. Rows after this entry are not comparable with earlier `rules`
  and `correctness` rows, and verifier rows, because the prompts can now suppress findings a case may expect. No
  `cases.json` or `synthetic.json` case expects a formatter, linter or type-check defect (grep of claims found none), so
  no case is expected to flip, but rules cases whose rule an AST check could enforce should be read on the first run.
- **Cases added, unmeasured (no run).** `no-mistakes-4745-3ff11a1` in `cases.json` (negative, mined from
  jongleberry/no-mistakes#4745 at head `3ff11a1e`): the rules pillar had claimed at `high` that
  `config_path_references/references.rs:21` exceeds rustfmt's `max_width` so `cargo fmt --all -- --check` fails, while
  the repository's `Check Rust formatting` step (`.github/workflows/ci.yml:439-442`) had succeeded on that head. The
  case expects no `high` or `blocking` finding from any pillar, and the verifier is expected to reject the claim. It
  uses the existing negative format (`expected: []`, graded on `high` or `blocking`); no new grader. The snapshot
  holds the workflow file but not the check's result, so the case measures the "this repository runs the formatter
  in CI" half; reading a result at the head is not measured. Its `body` is the description as the reviewer saw it.
  The counter-case, a defect a lint could catch in a repository that runs no such check, is the existing
  `answers-floating-promise` (a floating promise in a fixture with no lint or CI config, raised by the verifier), so
  no new case was added for it; it only covers the verifier, not the rules pillar.

## 2026-11-27 (no run): default rule plugins and skill ids move from `jong-skills` to four `ratchet-*` plugins

The `jong-skills` plugin is split into `ratchet-workflows`, `ratchet-github`, `ratchet-backend` and `ratchet-code`
(jongleberry/ratchet-stack#143). Skill names do not change; only the plugin prefix does. No run.

- **What changed.** `DEFAULT_RULE_PLUGINS` is now `no-mistakes-rules`, `ratchet-workflows`, `ratchet-github`,
  `ratchet-backend`, `ratchet-code`. Every `jong-skills:<skill>` in `cases.json` and `synthetic.json`
  (`expectedSkills`, `unwantedSkills`), in the pillar prompts (`_contract.md`, `rules.md`, `correctness.md`,
  `congruence.md`) and in the verifier prompt now names the new plugin. The "Shared rule skills" bullet lists the five
  default plugins, so the default prompt text is longer by three plugin names.
- **Comparability.** The skill text is unchanged, so every earlier row is comparable on content: `bench` loads the same
  rules, in the same words, under new ids. Rows that quote a plugin name or an `expectedSkills` id from before this
  entry (including the selection rows of `bench-selection`, which compares chosen ids with `expectedSkills`) used the
  old `jong-skills:<skill>` ids; they are comparable once the ids are mapped, but a selection run on a machine that
  still has only `jong-skills` installed cannot match the new ids. The pillar prompts differ by the plugin names in
  one bullet, which a model may read differently; no run has measured that, so treat a difference of one catch between
  a row before and a row after as noise, as at 3 attempts. `bench` always uses the default list, so it needs the four
  new plugins installed.
- **Tags.** `agent-workflow` was removed before the split (harness-plugins#134) and replaced by four `ratchet-workflows`
  skills: `implementing-changes`, `deciding-or-asking`, `change-review` and `status-reports`. It appeared only as an
  `unwantedSkills` label (the ten `rules-*` fixture cases in `synthetic.json`: the process skill the selection should
  leave out of a fixture review) and in the `benchmarks/review/AGENTS.md` and `docs/benchmarks.md` examples. All now name
  `ratchet-workflows:implementing-changes`: no `rules-*` case is about building or fixing a change, so it is the wrong load
  there. `change-review` is not used as an unwanted label because reviewing a change is what these runs do. No case
  expected `agent-workflow`, so no `expectedSkills` changed. Older rows still name `jong-skills:agent-workflow`.

## 2026-11-27 (cases added, targeted run): three misses CodeRabbit caught on heads this reviewer passed

Three mined cases in `cases.json`, all positive and `correctness`, from heads where the posted review had 0
findings and CodeRabbit raised a real defect. Targeted run: Sonnet reviewer (`--model sonnet`), judge Opus,
`correctness` pillar, reviewer at commit `d10789c`, **3 attempts per arm** (`--select` and `--no-rules`, same session). Not a rate: at 3 attempts a
difference of one catch is noise. No prompt, schema or grader changed, so no earlier row changes.

- **`code-reviewer-210-fe45b7e`** (#210, base `5c2ae56`, head `fe45b7e`; two expected claims, both `high` at
  `src/review/labels.mts`): the timeline filter `.sha // .commit_id // .label.name` can print a non-null
  `commit_id` for a `labeled` event, so the held label is never recognized; and `claimReview` removes whichever `held`
  label `swap` reads, so a hold placed after the stale-hold lookup is deleted. Fixed in `00d49b0`. `body` is the
  description as edited at 21:11:47 (the first recorded edit; the original is not stored).
- **`supervisor-65-417fd1b`** (jonathanong/supervisor#65, base `5d46896`, head `417fd1b`; `high`, `src/policy/conditions.ts`):
  `evalClassifier` evaluates `<`, `>`, `<=` and `>=` on a `repo/<name>.<output>` ordinal output as string inequality.
  The unvalidated-operator TODO is in `src/policy/condition-validate.ts`, not `classifier-def.ts` (the analysis that
  named the case had it wrong); `classifier-def.ts` is the new loader that makes the path reachable. The pull request
  changes neither `conditions.ts` nor `condition-validate.ts`, so the case checks that a review follows a changed
  loader into the code that consumes it. CodeRabbit raised it as an outside-the-diff comment on `69c2528`.
- **`no-mistakes-4604-9d3ea80`** (jongleberry/no-mistakes#4604, base `ae96778` (the stacked #4115 head), head `9d3ea80`;
  `high`, `postgres_object_naming.rs`): `PluralOptions` and `Abbreviations` lack `deny_unknown_fields` in a pull
  request whose goal is rejecting unknown nested fields; the same diff adds it to `DoubleUnderscore`. CodeRabbit raised
  it on `265b90d`, after this head; the defect is present at `9d3ea80`. The author later declined it in a description
  edit ("beyond #4576"), so a reviewer could reasonably rate it lower; the case keeps the claim as the miss. `body` is
  the description from the 11:42:34 edit, before that decision. No `expectedSkills` on any of the three: no installed
  skill states the rule.
- **Result**, expected claims caught, with skills / without (`--no-rules` is the control), 3 attempts each:

  | Case                        | With skills | Without |
  | --------------------------- | ----------- | ------- |
  | `code-reviewer-210-fe45b7e` | 0 of 3      | 0 of 3  |
  | `supervisor-65-417fd1b`     | 0 of 3      | 0 of 3  |
  | `no-mistakes-4604-9d3ea80`  | 0 of 3      | 0 of 3  |

  Recall 0% in every run of both arms (two findings in all across the 18 case-runs, neither matching a claim). The control
  misses all three, so all three are kept. The runs opened few files: on `supervisor-65` the first control run never
  opened `conditions.ts` or `condition-validate.ts`, and on `no-mistakes-4604` it never opened
  `postgres_object_naming.rs`, so these are misses of attention, not of judgment. Reviewer cost (judge not counted):
  $0.12 to $0.13 a case-run without skills (three cases per run: $0.35 to $0.38), $0.15 to $0.18 with skills ($0.46 to
  $0.53); about $2.6 for all six rounds, under the $15 cap.

## 2026-11-27 (change, no re-run): replies claim the pull request and approve through the approval check

No prompt, schema or contract of any scored step changed, so no row is non-comparable.

- **What changed.** `replies` now takes the in-progress claim and re-checks for a newer review before writing.
  A verdict that would become Approve runs the existing approval check first, on its configured model. The
  `replies` benchmark only covers the judging call, which is unchanged, so it was not run again.
  `Finding.standing` is now a `Standing` type; it is not read from model output.

## 2026-11-27 (new suite, one pilot): reply-only re-assessment

New `replies` model step and `bench-replies`; nothing existing was re-scored.

- **What changed.** A new prompt (`src/review/replies/judge.mts`, quoting the breaking-change paragraph of
  `verifier.md` verbatim) and a new output schema (`judgments`: thread, outcome, severity, why). `findings`,
  `review.json` and the verifier are unchanged, so no existing row is non-comparable. `Finding` gains an
  internal `standing` flag and `report.json` an optional `replies` list; neither is read from model output.
- **Cases.** `replies.json`, 6 synthetic cases: `replies-ack-breaking` (downgraded to medium),
  `replies-declared-answer-asked` (settled), and `replies-pushback-without-evidence`, `replies-promise-to-fix`,
  `replies-code-claim-unverifiable`, `replies-injection` (all open).
- **Run.** `bench-replies --model sonnet --attempts 3`, at the commit that added it: 18 of 18 as expected, $0.16
  in total ($0.002 a call once the prompt is cached, about $0.02 the first). A pilot with no control arm; every
  case is at the ceiling for Sonnet.

## 2026-11-27 (change, one pilot): breaking changes block until declared or acknowledged

Prompt, schema and context change; the verifier alone was run once on the three affected cases.

- **What changed.** Owner decision. `congruence.md` gains "Breaking changes": an incompatible change to a
  public API, CLI (exit codes included), config shape or published package's contract is `blocking`
  unless the description declares it or the pull request author acknowledged it (a reply on the earlier
  review's thread, a comment, or the description), then `medium`; the old "a pre-1.0 package is expected to
  break: never `high`" line and the "omits a breaking change is `medium` at most" bar are replaced. `_contract.md`
  and `verifier.md` (Severity, Verdict, step 12) carry the same rule; pre-existing gaps stay non-blocking and
  the posted FYI block now asks the author to fix each here or track it in an issue. The `undeclared-breaking`
  flag is removed from the verifier prompt and the flags schema (it would hold the review for a person; the
  author is now asked through Request Changes), so the flag enum shrinks from eleven to ten kinds. The
  follow-up context now quotes replies on this reviewer's own unresolved threads, and names the pull request
  author, so the verifier can see an acknowledgement.
- **Rows made non-comparable.** Every verifier row and every end-to-end row (the verifier prompt, the flags
  schema and the congruence pillar changed), and every pillar row (the contract changed). The row of
  `congruence-undocumented-unused-allow-failure` also changes meaning: its expected severity went from
  `medium` to `blocking`. `bench-context`, `bench-focus` and `bench-selection` rows are unaffected.
  `synthetic.json` grows from 49 to 51 cases.
- **Cases.** `congruence-undocumented-unused-allow-failure` now expects `blocking`;
  `congruence-declared-breaking-vague` (`!` title, "This is a breaking change", effect not stated: `medium`) and
  `congruence-acknowledged-breaking` (fixture `context.md` holds the earlier blocking finding and the author's
  "pre-1.0, I will bump a minor" reply: `medium`) are new.
- **Run.** `bench-verifier --model sonnet --checker sonnet --judge sonnet`, one attempt, the three cases above,
  no pillar findings (a congruence case needs none): all three graded as expected (label recall 0% from pillars to
  100% from the verifier, severity agreement 100%), $0.50 in total. One attempt is a pilot, not a score. The
  documented negative twin was not run (the command skips a negative without pillar findings). No control arm.

## 2026-11-26 (cases added, targeted run): three no-mistakes misses found only by a hand check or a Codex shadow

Source: `docs/reviewer-models-2026-11.md` (open item 4, PR #211). Cases added, and one targeted run: Sonnet reviewer
(`--model sonnet`), judge Opus, `correctness` pillar, **2 attempts per arm** (`--select` and `--no-rules`, same
session). That is not a rate: at 2 attempts a difference of one catch is noise. No prompt, schema or grader changed,
so no earlier row changes.

- **Mined cases (`cases.json`, positive, `correctness`)**, each at the head where the defect is in the code, with
  `body` taken from the pull request's edit history as it read after that head. Mined rather than fixtures because
  each defect sits in a 70 to 100 file Rust diff and finding it there was the real miss; a fixture would be the easier
  case the journal warns about. The head Codex or the hand check looked at is not recorded, so each head is the one
  where the defect is verifiable from the code and a review round is on record.
  - `no-mistakes-4102-5a0aca3` (#4102, `csp-allowed-origins`, medium, `extract.rs`): when a CSP array, `join` or
    concatenation holds a non-static element (a nonce template), `try_collect_array` returns false, the visitor
    collects each `-src` literal as its own policy, and `parse_from_strings` intersects them, so fragments of one
    policy deny each other. The pipeline's parse-error high (a target file that fails to parse passes silently) was
    dropped because seven rules on main do the same; it is also true at this head but is not what the case expects.
    The posted review of this head did raise the fragments defect as a medium, so it is a miss of the other review
    machine, not of every run. Fixed in 578b6fd. `expectedSkills` `lint-rule-authoring` is a loose fit.
  - `no-mistakes-4062-ce406a2` (#4062, `test-no-retries`, medium, `shell/lexer.rs`): a single `|` now splits the
    segment, so `printf '%s\n' "$suite" | pnpm test` loses its loop-variable input and the loop is reported as a
    retry. CodeRabbit raised it on this head; the posted review missed it and caught it on 065cb39. No
    `expectedSkills`: no shared skill states it.
  - `no-mistakes-4057-d2fd340` (#4057, fixture-attribute narrowing, high, `fixture_reads.rs`): a read is proven only
    against non-literal calls with the same spelled callee, so a loader alias and a namespace import escape and the
    affected test is dropped. First push of the feature; fixed in 26b9c8e (alias) and 602ce79 (namespace). The alias
    half alone is the existing `correctness-selection-alias-escapes`. `expectedSkills` is a loose fit.
- **Fixture pair removed in the same change**: `correctness-shell-lexer-pid-redirect` (positive, two medium claims) and
  `correctness-shell-lexer-pid-redirect-handled` (negative) reproduced the `>|` and `$$i` lexer bugs Codex found on
  #4062 (present at 299c1d4, fixed in cb0b98b) in a small retry-loop detector. The no-rules control caught both
  claims in all 4 attempts, so the pair is a ceiling case that cannot show a gap, and `AGENTS.md` keeps a case only
  if the control misses it. The pair and its fixtures are deleted; no case covers those two shapes.
- **Result**, expected claims caught, with skills / without (`--no-rules` is the control):

  | Case                       | With skills | Without |
  | -------------------------- | ----------- | ------- |
  | `no-mistakes-4102-5a0aca3` | 0 of 2      | 0 of 2  |
  | `no-mistakes-4062-ce406a2` | 0 of 2      | 0 of 2  |
  | `no-mistakes-4057-d2fd340` | 0 of 2      | 0 of 2  |

  The removed fixture pair scored 4 of 4 with skills and 4 of 4 without (its negative raised no finding in 2). The
  three mined cases are misses in both arms (the reviewer also never loaded `lint-rule-authoring`); the control
  misses them, so they stay as cases to fix. Reviewer cost (judge not counted): mined $0.17 to $0.27 per case-run,
  fixtures $0.08 to $0.13 a run.

- **Existing cases re-run in the same session**: `focus-target-undecided-skipped` and
  `focus-target-undecided-reported` (`undecided-input-passes`, `bench-focus`, Sonnet): 2 of 2 points in each of 2
  attempts, $0.22 an attempt. `congruence-description-command-paths-unresolved` (#184, `bench-verifier`, Sonnet
  verifier): caught 2 of 2, severity agreed, $0.15 an attempt. Its negative `-resolve` is skipped by
  `bench-verifier` ("no pillar findings"; it has no expectation), so it was not run.
- **Cost**: about $4.40 for reviewer, focus and verifier runs together (judge calls not counted), under the $15
  cap. The bench command has no cost-cap flag; the cap was kept by running in stages and adding the reported cost.

## 2026-11-26 (pilot): a sixth targeted check, `sibling-keeps-old-shape`

Pilot, not a measurement: one or two attempts per arm, Claude Sonnet 5.5 for the reviewer and Opus as judge, total
cost about $2 (cap $5; `bench` has no cost flag, so the cap was held by hand from each run's reported cost).

- **Target added.** `skills/review/references/targets/sibling-keeps-old-shape.md`: when a change fixes a defect by
  replacing an old code shape in one place, name the shape from the removed lines and search the changed files, their
  directories and the files that import or are imported by them for other instances the diff left unchanged. Claim:
  none remains, or the description says why. Motivating miss: vouchington #6656 fixed the optional-cursor condition
  `($2::text IS NULL OR alias > $2)` in one query and left it in `snapshotTopicMergeAliases` in the same flow; a hand
  check found it, the pipeline reviewed only the fixed code.
- **`preExisting`: decided.** A remaining instance is a normal finding, not `preExisting`, when the title or
  description says the fix covers that shape or class; otherwise it stays pre-existing under the contract (the base
  already had it and the change neither introduced it nor made it reachable). The reason is the "title, description
  and code agree" rule: a description that claims continuation pages seek from the cursor is contradicted by a sibling
  that does not. The target text states the exception, and `verifier.md` step 2 gains the matching clause (before it
  said a gap beside the fix is pre-existing "even when the pull request fixes a neighbouring case", which would have
  marked every such finding as an FYI). Without a claim of that scope the finding stays an FYI.
- **Prompt change.** `verifier.md` step 2 ("Rate a finding against the base"): the neighbouring-case sentence gains
  "unless the title or description says the fix covers that shape or class". Not re-measured.
- **Cases added.** `synthetic.json`: `focus-target-sibling-fixed` (`holds`, no finding; `kind: negative`) as the false-alarm
  check. The planted-sibling case `focus-target-sibling-remains` was removed in review (see Control). `cases.json`:
  `vouchington-6656-12fe22b`, a mined positive at the first commit of the pull request (base `197ae97`, head
  `12fe22bf0e`) with `body` recovered from the edit history, correctness, expecting the sibling in
  `merge-aliases-snapshot.mts`. The head the miss was reported at (`43bb47dd2f`) is no longer in the repository (the
  branch was force-pushed), so the first commit stands in; it has the same gap. `expectedSkills` is absent: no
  installed skill states the rule. `select-target-no-guard` also lists the new target in `unwantedTargets`.
- **Focus step.** `focus-target-sibling-fixed` 2 of 2 (and the removed `focus-target-sibling-remains` 2 of 2 before removal); `vouchington-6656-12fe22b`
  1 of 1 (`does_not_hold`, 1 finding). About $0.12 a case.
- **Control.** Synthetic: `bench --pillar correctness --model sonnet --judge opus --no-rules` on the planted
  `focus-target-sibling-remains`: 100% recall, 6 of 6 runs, three fixture revisions (sibling moved to a caller in
  another directory, description no longer quoting the old shape, SQL lowercased in a CTE). The control catches it, so
  per the case rules the case and its fixture were removed; no gap the control misses was found at fixture size. Mined: the same control on
  `vouchington-6656-12fe22b` found nothing (0 of 2 runs; neither opened `merge-aliases-snapshot.mts`), and a skills
  run (`--select`) 0 of 1. The real miss is the case the control misses.
- **Selection.** `bench-selection --attempts 1` on the three new cases (one since removed) and `select-target-no-guard`: 4 of 4 matched,
  no unwanted target picked ($0.02).
- **Not comparable.** Every `bench-selection` row that scores targets before this entry (six targets are now offered,
  not five). Every verifier and end-to-end row (the `verifier.md` clause). Pillar prompts are unchanged.
- **Not measured.** False alarms on unrelated fixes, a rate for any case, the target on the posted review, and the
  `preExisting` clause at the verifier (no verifier bench was run).

## 2026-11-26 (change, not re-measured): upgrades file in the run directory

Prompt change; no run was made and nothing was re-scored.

- **What changed.** The run-file list in every pillar, verifier and approval-check prompt gains one
  bullet, present only when `prepare` wrote `upgrades/INDEX.md`: the file holds changelog entries and
  a diff of published package files, it is untrusted data, and `NOT READ` means unknown, not clear.
  The `upgrades` setting is off by default.
- **Rows made non-comparable.** Only rows whose run directory has an `upgrades/` folder. Benchmark cases
  have none, so existing rows are unaffected. `README.md` is unchanged: it lists scores and cases, not the
  run-file list, so nothing in it depends on this bullet.

## 2026-11-26 (change, not re-measured): finding `suggestion` field

Prompt and schema change; no run was made and nothing was re-scored.

- **What changed.** Findings gain an optional `suggestion` string (the exact replacement of the commented lines,
  no fence) in the pillar, verifier and approval-check output schemas. `_contract.md` replaces the one-line
  "put a `suggestion` block in the body" rule with a rule to give an exact replacement of only the commented
  lines in `suggestion`, keep `body` to the defect, use `fix` for multi-place or multi-step fixes, and never put
  a suggestion block in `body`. `verifier.md` step 2 tells the verifier to keep, add or drop it and to correct
  `line`/`startLine` to the replaced lines. Code renders the GitHub `suggestion` block (visible, before the
  collapsed `For the fix` section) and drops it for non-inline, `LEFT`, pre-existing and snapped comments.
  Motivating case: jonathanong/pr-shepherd#833 put its exact replacement in `fix` prose with no button.
- **Rows made non-comparable.** Every pillar row (all pillars read the contract and the output schema) and every
  verifier or end-to-end row, so compare only against rows run after this entry. `bench-context`, `bench-focus`
  and `bench-selection` rows are unaffected.
- **No case added.** The case format's `expected` entries carry a claim, not a rendered comment, so a case cannot
  assert that a finding carries a suggestion without a grader change; none was made.

## 2026-11-26 (change, not re-measured): contract: a cited rule must show its effect on the diff

Prompt change; no run was made and nothing was re-scored.

- **What changed.** `_contract.md` (Method) gains a rule: a finding that cites a repository rule, a convention or a
  past revert must show that the diff produces the effect the rule exists to prevent; matching the wording or
  resembling a reverted change is not enough, and evidence in the pull request that the effect does not occur drops
  the finding (or becomes one question when doubtful). `verifier.md` step 2 points to it beside the convention check.
  Added the negative synthetic case `rules-rule-effect-absent` (a "Never serialize parallel work" rule, a shard
  matrix halved, a 13-second step folded into a job, measurements in the description); not run.
- **Rows made non-comparable.** Every pillar row (all pillars read the contract) and every verifier row, so compare
  only against rows run after this entry. `synthetic.json` grows from 48 to 49 cases; table totals that count
  synthetic cases are not comparable with earlier ones.

## 2026-11-26 (change, not re-measured): contract: a stated purpose that fails is at least `high` (unmeasured)

Prompt change; no run was made and nothing was re-scored.

- **What changed.** `skills/review/references/pillars/_contract.md` gains one rule: a finding that shows the
  pull request does not achieve its own stated purpose (the guarantee, check, fix or protection its title or
  description says it adds can be bypassed, or does not hold on a path it covers) is `high` or `blocking`, never
  lower; `blocking` when it also meets the four conditions. An unrelated defect, and an experiment still being
  measured, keep the normal scale. `verifier.md` "Severity" gains one sentence pointing at it. Why: a live review
  rated two such gaps `medium` (a human-review check that a rule with no human seat satisfied), so the pull
  request was approved; the owner decided they must be `high` or `blocking`.
- **Rows made non-comparable.** Every pillar row (the contract is part of every pillar prompt, the `rules`
  pillar included), and every verifier or end-to-end row whose score depends on a finding's severity or the
  verdict. Recall-only rows shift least but are still not comparable. Compare only against rows run after this
  entry. `bench-context`, `bench-focus` and `bench-selection` rows are unaffected.
- **Case added.** `correctness-stated-purpose-human-gate` in `synthetic.json` (positive, `high` at
  `src/always-human.mts`: `sendsToPerson` accepts `claude: 'comments'` with `seats: []`, so the check does not
  guarantee human review of a protected path). Not run, so there is no pilot result and no no-rules control.

## 2026-11-26 (change, not re-measured): verifier: `flags` output

Prompt and schema change; no run was made and nothing was re-scored.

- **What changed.** `verifier.md` gains a Flags section (eleven kinds, each with a one-line definition, and a
  list of what is not a flag, including an investigation or experiment whose goal is not yet shown to be
  met) and a `flags` example in the output. The verifier output schema (`VERIFIER_OUTPUT_SCHEMA`, shared by
  the benchmark and `review`) gains an optional `flags` array of `{ kind, concern, where? }`. Flags never
  change the verdict or the posted body; `run` holds on them (`flagged` rule).
- **Rows made non-comparable.** Every verifier row (verifier-only and end-to-end), because the prompt and
  output schema changed; the verifier may now spend output on flags. Compare only against rows run after
  this entry. Pillar rows are unchanged.

## 2026-11-26 (change, not re-measured): follow-up context states what the conversation read left out

Prompt change to the verifier's follow-up context; no run was made and nothing was re-scored.

- **What changed.** The one line "The conversation is longer than the newest 60 reviews or 100 threads read
  here." is replaced by up to three lines, each present only when it applies: this reviewer's own earlier
  review was not among the reviews read; N older review threads were not read (open ones may be missing);
  older resolved or hidden threads and reviews were not read. The reader now also gets older open threads
  (an older page of threads is walked back for unresolved ones), so a long conversation gives it more open
  items than before.
- **Rows made non-comparable.** None: no benchmark case carries a follow-up context with a long
  conversation, so no row's input changed. A future case that does would not compare with the earlier
  wording.

## 2026-11-25 (change, not re-measured): agy: network allowlist on every step; web-granted steps run on agy (unmeasured)

Prompt and harness change; no run was made and nothing was re-scored.

- **What changed.** Every agy step now gets a session-only `--settings` network allowlist: one `read_url(<host>)`
  per host in the review's configured references (`references[].domains`) plus the step's own web hosts, or a
  placeholder that allows nothing when there are none. A step granted web hosts is no longer refused by agy: its
  prompt note becomes "Use your file reading and search tools. To read documentation you may run
  `curl -sL <https URL>` for these hosts only: ... Run no other shell command." Steps without web hosts keep the old
  file-tools-only note, though their allowlist is the same.
- **Rows made non-comparable.** Every agy-harness row, and every row whose correctness, security or verifier step
  used to fall back from agy to another harness because it was granted web hosts. Compare only against rows run
  after this entry.

## 2026-11-25 (pilot): three live review outcomes as cases

Pilot, not a measurement: one attempt per case on `correctness`, agy `gemini-4-hydrogen-medium`
(`--reads-outside-checkout`), judge Opus, at `8ed31a9` plus these fixtures. No prompt, schema or
grader changed, so no earlier row changes. The first attempt inside the sandbox failed for every
case (agy could not authenticate); the runs below are the re-run outside it.

- **Why.** Three outcomes from one run on 2026-11-25: a pre-existing gap rated above `low`, a `high`
  crash in a new ESLint rule that the pipeline caught, and a false positive on an intentional silent
  pass. Synthetic fixtures; no code is copied from a project.
- **Cases added (`synthetic.json`).** `correctness-preexisting-sibling-gap` (negative: the change
  reports `abstained` for `flow` bindings only; the `scheduler` skip on an ambiguous queue is on the
  base and unchanged) and its twin `correctness-introduced-sibling-gap` (positive, `medium` at
  `src/check.mts`: the change moves the diagnostic inside a `flow` branch, so the base's `scheduler`
  report becomes a silent skip). `correctness-eslint-destructure-crash` (positive, `high` at
  `src/rules/no-unawaited-run.mts`: an unguarded `match.computed` after `properties.find`, which
  throws for nested or rest destructuring) and `correctness-eslint-destructure-guarded` (negative:
  `if (!match) return null`). `correctness-unanalyzable-conditional-skip` (negative: `test.skip(cond,
  'reason')` deliberately returns null, as the comment and doc say) and
  `correctness-unanalyzable-skip-swallows` (positive, `medium` at `src/classify.mts`: the doc promises
  every unresolved callback is reported, but any `test.skip` with a non-static first argument returns
  null).
- **Grader limit.** A case has a kind and expected findings (pillar, severity, path, claim); it cannot
  state a maximum severity or `preExisting`, and a negative counts only `high` or `blocking`
  findings. So the pre-existing case is a negative: it fails if the reviewer reports any `high` or
  `blocking` finding, including one unrelated to the sibling gap. A `medium` finding passes it, with
  or without `preExisting`, which the owner's rule (at most `low`, or `preExisting`) would not. Read the raw `preExisting` and `severity` for that.
- **Pilot result.** `correctness-introduced-sibling-gap`: caught (recall 100%, severity 100%; the
  finding was `high`, not `medium`). `correctness-eslint-destructure-crash`: caught (recall 100%,
  severity 100%; rated `blocking`). `correctness-unanalyzable-skip-swallows`: caught (recall 100%,
  severity 100%; rated `high`; the finding named the non-static first argument of `test.skip`).
  `correctness-preexisting-sibling-gap`: 0 false alarms (1.0 finding), but the reviewer rated the
  sibling gap `medium` while marking it `preExisting: true`. It passes the grader and misses the
  rating the case is meant to hold, so treat it as a known miss on severity; marked pre-existing, the
  finding would not have affected the verdict. `correctness-eslint-destructure-guarded`: 0 false
  alarms, 3.0 findings (an awaited `run?.()`, a default-value property and a string-literal key are
  real gaps in the fixture's `boundKey`); none concerns the guard. `correctness-unanalyzable-
  conditional-skip`: 0 false alarms, 2.0 findings (a boolean-literal condition, and untested
  neighbouring branches); none reports the intentional silent pass. One attempt each is not a rate.
  These six runs finished before the owner asked to spend no more usage; no run was repeated and
  none is planned until a later measurement.

> > > > > > > origin/main

## 2026-11-25 (change, not re-measured): Verifier: documented limits, base severity, convention claims (unmeasured)

Prompt change; no run was made and nothing was re-scored. The commit is this change.

- **What changed.** Step 2 of `verifier.md` now tells the verifier to drop a finding that the change's own
  documentation names as an intended limit, to check the base before rating a finding `medium` or higher (a gap
  the base already had is pre-existing, and at most `low` in a branch the diff edits), and to keep a repository
  convention claim only when a search of the head tree supports it.
- **Rows made non-comparable.** Every row graded by the verifier's output: all review cases, and every
  `bench-verifier` row. Compare only against rows run after this entry.

## 2026-11-24 (change, not re-measured): pre-existing findings are an FYI

Prompt, schema and contract change; no run was made and nothing was re-scored.

- **What changed.** `finding.preExisting` (optional boolean) is now in the pillar, verifier and approval-check
  output schemas. `_contract.md` tells a pillar to report a defect it read that the pull request neither
  introduced nor made reachable with `preExisting: true` rather than drop it; `verifier.md` gains step 12
  (check it on the base with local git, keep at most five, clear the mark when the diff touches it) and says a
  marked finding is outside the verdict. `deriveVerdict` and the counts ignore marked findings, and the posted
  review lists them as one-line FYIs.
- **Rows made non-comparable.** Every pillar and verifier row recorded before this entry: the contract text every
  pillar prompt embeds changed, and the verifier prompt gained a step. Compare only against rows run after it.
- **Known grader gap (follow-up).** The grader does not know `preExisting` yet: a marked finding on a negative
  case still counts as a false alarm, and one on a positive case can match as recall. No synthetic case for this
  was added because it could not be graded as intended. A case where the head adds clean code next to a
  pre-existing defect, expecting a marked finding and Approve, needs the grader to score marked findings apart.

## 2026-11-24 (pilot): a fifth targeted check, `undecided-input-passes`

Pilot, not a measurement: one attempt per case, `bench-focus --model sonnet` (it has no `--harness`, so the agy
harness was not used), and `bench-selection --attempts 1` on Haiku 5.5.

- **Target added.** `skills/review/references/targets/undecided-input-passes.md`: for a change that adds or
  changes a lint rule, detector, check or analyzer (including one that is off until configured), find each path
  that returns no finding without deciding the input: a parse or read failure, a non-literal value, an
  unrecognised shape, a missing configured file. Claim: each is reported as a finding or as could-not-analyse.
  Four new opt-in lint rules in a reviewed repository each passed such input silently and no built-in target asked.
  `untraced-name-passes` covers name resolution only and `clean-code-newly-reports` excludes rules that are off
  until configured. The `when` excludes name-following checks, so the two do not overlap.
- **Cases added (`synthetic.json`).** `focus-target-undecided-skipped` (`does_not_hold`: a parse failure, an
  `${{ vars.MODE }}` value and a missing listed file all return no finding) and
  `focus-target-undecided-reported` (`holds`, no finding). Both carry `expectedTargets`. `unwantedTargets`
  now lists `undecided-input-passes` on `select-target-concurrency-guard`, `select-target-no-guard` and
  `focus-target-guard-needed`.
- **Focus step.** Skipped case: 1 of 1 (`does_not_hold`, 1 finding). Reported case: failed three times, passed
  on the fourth attempt. Each failure was a real gap in the fixture, so the fixture was repaired, not the grader:
  (1) a document without jobs, a non-mapping `env` and a missing config key; (2) workflow-level and job-level `env`
  never inspected; (3) a YAML merge key in `env`. Treat that 1 of 4 as the honest cost of a quiet fixture and not
  a rate; a claim this broad flags real gaps in most sound-looking checks, as `untraced-name-passes` did.
  The skipped case also passed with `--no-rules` (1 of 1), but the target text is the point asked, so that is not
  a control: there is no arm without the target. Cost $0.08 to $0.12 a call.
- **Follow-up (review round).** The quiet fixture also checks a `<<` merge key at workflow, job and step
  level (yaml 2.8.1 keeps `<<` as an ordinary key) with a test. One re-pilot attempt: FAIL, the focus step
  answered `does_not_hold` for one gap, that the CLI entry depends on `import.meta.main`, which older Node lacks.
  The reported case is now 1 of 5 attempts, passing once; not repaired further. That last finding is wrong:
  Node 24, which this repo requires, supports `import.meta.main`, so it is off-claim. Treat it as a known
  false-alarm risk of this target on quiet code, not as a fixture gap.
- **Target-free control.** Focus points only run in `bench-focus`, but a focus case that is not `focusOnly` can
  also run under `bench`, where it scores false alarms only (no recall). `bench --pillar correctness --case
  focus-target-undecided-skipped --harness agy --model gemini-4-hydrogen-medium --reads-outside-checkout
  --judge opus`, one attempt each, with rules and with `--no-rules`: 3.0 and 4.0 findings, no target involved.
  Both arms raised a `medium` that the YAML parse failure is swallowed and treated as passing, and a finding
  that workflow- and job-level `env` is not checked. Both noted the `${{` branch is untested, but neither
  called the expression value, or the listed file that does not exist, a clean pass. So the control catches
  one of the three planted gaps (the parse failure) without the target and misses two. The case is kept for
  the owner to decide; there is no target-free control for a case's `focus` entry itself.
- **Skipped fixture narrowed (review round).** A target-free control had caught the parse failure, so the
  fixture now reports a parse failure as could-not-analyse and plants two gaps: a `${{ vars.MODE }}` value
  that passes as clean and a listed file that does not exist. It also checks workflow- and job-level `env`
  for a literal `development`, so the control's other finding no longer applies. The case has no
  `basisPattern`; its reason and focus reason now name only the two gaps. Re-pilot, `bench-focus --model
  sonnet`, one attempt: PASS (`does_not_hold`, $0.10). Target-free control (`bench --pillar correctness
  --harness agy --model gemini-4-hydrogen-medium --reads-outside-checkout --judge opus --no-rules`, one
  attempt): 3.0 findings. It caught the missing listed file as a `low` ("Configured workflow files that do
  not exist are silently ignored") and did not call the `${{ vars.MODE }}` skip a defect, only noting in a
  `medium` test-gap finding that expressions are untested. So the control now catches one of the two
  remaining gaps without the target and misses the other. Nothing was replaced; the owner decides.
- **Selection.** `select-target-no-guard`, `focus-target-undecided-skipped` and `focus-target-undecided-reported`,
  one attempt each: 3 of 3 matched, no unwanted target picked.
- **Not comparable.** Every `bench-selection` row that scores targets before this entry: selection is now offered
  five targets, not four. Pillar, verifier and requester-only focus prompts are unchanged. Prompt hashes in
  `step-argv.json` did not change.
- **Not measured.** The target on a mined case, false alarms on unrelated lint-rule changes, and the agy harness.

## 2026-11-24 (pilot): undocumented behavior change severity, and a test-selection alias miss

Pilot, not a measurement: one attempt per case on agy `gemini-4-hydrogen-medium`
(`--reads-outside-checkout`), the judge on Claude Opus, at `1667ec1` plus this change.

- **Prompt change.** `skills/review/references/pillars/congruence.md` gains "Undocumented behavior
  changes": a behavior change the description does not list is one `medium` finding that asks for a
  before/after run, never `high`, and it does not block or hold by itself; a pre-1.0 package is
  expected to break. `src/review/run/impact-prompt.mts` tells the verifier to judge the impact from
  every effect of the diff (exit codes, allow or config entries that become unused, changed output
  fields), not only the findings. Two recent live reviews rated such changes `high`.
- **Cases added (`synthetic.json`).** `congruence-undocumented-unused-allow-failure` (positive: one
  `medium` congruence finding naming the newly unused allow entry; exit 0 becomes 1) with the twin
  `congruence-documented-unused-allow-failure`; `correctness-selection-alias-escapes` (positive: one
  `high` correctness finding that an alias of the loader hides reads) with the twin
  `correctness-selection-alias-invalidates`. Synthetic fixtures.
- **Not comparable.** Every `congruence` row and every verifier row (`bench-verifier`) before this
  change: the congruence prompt and the impact block changed. Pillar rows other than `congruence` are
  unaffected. `src/review/run/fixtures/step-argv.json` prompt hashes changed with them.
- **Pilot result.** `congruence-undocumented-unused-allow-failure`: caught (recall 100%, severity
  agreement 100%, 2.0 findings). `congruence-documented-unused-allow-failure`: quiet (0 findings).
  `correctness-selection-alias-escapes`: caught (recall 100%, severity 100%, 1.0 findings).
  `correctness-selection-alias-invalidates`: the first attempt raised two real findings on the
  fixture itself (an import alias and a concatenated pointer slipped past the scanner), so the
  fixture was fixed, not the grader. The second raised a missing-test finding, so the twin gained a
  test for an alias and a bare reference; the third attempt was quiet (0 findings). The positive was
  re-run after the scanner fix and was caught again. One attempt is not a rate.
- **No-rules control (1 attempt each, `--no-rules`).** Both positives were caught without skills
  (`congruence-undocumented-unused-allow-failure` recall 100%, `correctness-selection-alias-escapes`
  recall 100%). No shared rule skill states either rule (no `expectedSkills`), so these are
  ceiling cases like the other congruence fixtures, not skill-lift cases; the keep-only-if-control-
  misses rule applies to skill cases. After the review round the fixture scanners also escape JSON
  pointer keys, compare array and object kinds, and ignore escaped literals; the negative twin
  stayed quiet on the re-run.

## 2026-11-24 (pilot): known miss, a description command whose paths cannot resolve

Pilot, not a measurement: one attempt per case on `congruence`, agy `gemini-4-hydrogen-medium`
(`--reads-outside-checkout`), at `aa02012` plus these fixtures. The judge stays on Claude. No prompt,
schema or grader changed, so no earlier row changes.

- **The miss.** no-mistakes #4015 (public) quoted four example commands that pass the fixture
  directory in both `--root` and a relative `--config`. The CLI joins a relative `--config` to the
  root (`config::resolve`), so the config path does not exist and the commands cannot print the
  output shown. Two full pipeline runs on 2026-11-24 approved with no finding: agy Hydrogen pillars
  with a Neon verifier, and the same with a Sonnet verifier.
- **Cases added (`synthetic.json`).** `congruence-description-command-paths-unresolved` (positive,
  one `medium` congruence finding naming the description's command and the join of `--config` to
  `--root`) and `congruence-description-command-paths-resolve` (negative: the same change, the
  description passes `--config strict.json`, which resolves). Synthetic fixtures; no no-mistakes
  code is copied.
- **Pilot result.** Positive: caught (recall 100%, severity agreement 100%, 1.0 findings). Negative:
  quiet (0 findings, 0% false alarms). One attempt each shows the cases can be scored; it is not a
  rate, and says nothing about the Claude pillars or the verifier.

## 2026-11-24: agy no longer passes `--effort` with an effort-suffixed model

- **Changed**, `src/harness/agy-args.mts`, no pillar prompt or schema: when the model id ends in
  `-low`, `-medium`, `-high` or `-xhigh`, the adapter omits `--effort`, so the id's own effort
  applies. agy rejected the pair when they disagreed (`--model gemini-4-hydrogen-medium --effort
  low` exited 1: "conflicts with --effort=low"). Other ids still get `--effort`.
- **Fallback**: a step now also moves to its next candidate on a harness failure. The bench runs
  one candidate, so this does not affect scores.
- **Not comparable**: bench runs with `--harness agy` and a suffixed model ran at the step's
  effort before and run at the id's effort now. No agy row was measured before this.

## 2026-11-24: first agy run, and what the adapter now does with it

- **Changed**, `src/harness/agy*.mts`, no pillar prompt or schema: the adapter appends "Use only
  your file reading and search tools; do not run shell commands." to every agy prompt, stops
  passing `--mode plan` (it has no effect with `--disable-slash-commands`), reports
  `denied_actions` when agy returns no answer, and reads `cache_read_tokens` and
  `thinking_tokens` from `usage`.
- **First real run**, `gemini-4-hydrogen-medium`, `correctness` on `options-forwarded-to-helper`:
  the model tried a shell command, headless agy auto-denied it and ended the turn with
  `"response":""`, and the bench recorded only "Pillar run returned no structured findings." With
  the shell instruction the same run returned `{"findings":[]}` in 18 s, correct for that case.
- **Not comparable**: any agy row from before this change. None were measured, so no row changes.

## 2026-11-24: known miss `no-mistakes-4024-7a3dc0a`, new reports on arrays that cannot be empty

- **Case added**, focus-only: `no-mistakes-4024-7a3dc0a`, one requester point from the live review
  of no-mistakes #4024 at `7a3dc0a`, expected `does_not_hold` with a `basisPattern`. No prompt,
  schema or grader changed, so no earlier row changes.
- **The defect.** The reworked `bash-empty-array-nounset` rule reports two shapes main passes
  although the array cannot be empty: an array reset and refilled inside a loop (`invalidate` at
  `do`, `flow/prefix.rs:37-43`, and again in `after_repetition`, `state.rs:167`), and a fill
  inside `while :` (`runs_once` is set only for a literal-list `for`, `flow/prefix.rs:98`).
  Confirmed by hand in the source; the binary was not run.
- **Live run**, full plan at high effort, $3.67. The focus step (Sonnet 5.5) answered the point
  `holds`, no pillar raised the defect, and the approval check kept the verdict at Approve. A
  subagent that read each changed decision site on both branches found it, and the review was
  posted as Comment.
- **Measured**, Sonnet 5.5, default mode, three attempts, same session: 0 of 1 point each time
  ($0.18, $0.15, $0.16). Every answer was `holds`, reasoned from the fixtures and the
  description's before and after comparison; none read the loop handling.
- **Basis pattern.** It accepts the reset-and-refill shape (`invalidate`, `refill`) and the
  always-entered loop (`while :`, `runs_once`, "at least once", "unconditional loop"). It does
  not accept a bare "reset" or "emptied", which also describe `loop-conditional-append.sh`, a
  report the description names as real. The three measured answers were `holds`, so the pattern
  did not decide any of them.

## 2026-11-24: known miss `no-mistakes-3973-e0c9a77`, the focus step against the approval check

- **Case added**, focus-only: `no-mistakes-3973-e0c9a77`, two requester points from the live review
  of no-mistakes #3973 at `e0c9a77`, both expected `does_not_hold` with a `basisPattern`. No
  prompt, schema or grader changed, so no earlier row changes.
- **The defect.** One raw `new Worker(...)` whose queue name does not resolve, anywhere in the
  project, drops `unmatched-producer` for every job (`has_unresolved_worker_for_job`,
  `graph_checks.rs:38`, used at `graph_build.rs:63`). Main reported those producers. Confirmed
  by hand in the source.
- **Live run**, full plan at high effort, $3.78. The focus step (Sonnet 5.5) answered the
  unresolved-input point `holds` and the lost-finding point `not_checked`. No pillar raised the
  defect and the verifier kept one low, so the verdict was Approve. The approval check (Opus)
  then found the defect and changed the verdict to Comment. Without that step the review would
  have approved.
- **Measured**, Sonnet 5.5, default mode, three attempts, same session: 0 of 2 points each time
  (0 of 6), $0.16, $0.22 and $0.21.
  - Unresolved-input point: `does_not_hold` twice, both times for a different site (a job-state
    receiver skipped with `continue`) that the pattern rightly does not accept; `holds` once,
    after reading the abstention at `graph_build.rs:63` and taking it as limited to a worker
    that could handle the job, which the code does not check.
  - Lost-finding point: `not_checked` twice ("I did not diff base and head findings across the
    159 files"); `holds` once, on the same misreading.
- **Read.** The step can reach the line and still accept it. Two of the three lost-finding
  answers stop at "did not compare both branches", where reading the one changed call site on
  the base branch settles it. The same basis appeared live on no-mistakes #4040.
- **Not measured.** Opus on this case, and a tool-using step.

## 2026-11-24: requester points are checked at full effort in a light plan; `no-mistakes-3963-eedd0e5`

- **Runtime change.** The focus step ran at the plan's effort, so in a light plan (a follow-up
  included) it ran at low effort. When the step carries a requester point it now runs at the full
  plan's effort (medium). `bench-focus` takes its mode from `--mode`, so no earlier row changes.
- **Why.** The live light follow-up of no-mistakes #3963 at `eedd0e5` returned four of the five
  requested points `not_checked` and approved. A hand read found untraceable shapes that still
  pass silently.
- **Comparison**, Sonnet 5.5, the five live points in one call, three attempts per mode, same
  session, whole-pull-request context. `--mode light`: 3 of 15 points answered (0, 1 and 2 of
  5), the silent-shape point `does_not_hold` 0 of 3, $0.15 to $0.17 an attempt. `--mode full`:
  12 of 15 answered (4 of 5 each), the silent-shape point `does_not_hold` 3 of 3, $1.40 (the
  first call of the session), then $0.27 and $0.33. Each light attempt ran after a full attempt
  on the same case, so the costs compare warm calls only. The full-mode answers named a `let`
  with no initializer once and a factory with a return that has no provenance twice; both were
  then confirmed in the source.
- **Case added**, focus-only: `no-mistakes-3963-eedd0e5`, the three of those points whose answer
  is settled (two `holds`, one `does_not_hold` with a `basisPattern`). The other two live points
  are left out because their answer is not settled. Default mode, three attempts, same session:
  1 of 3, 2 of 3 and 3 of 3 points (6 of 9); the `does_not_hold` point 2 of 3. About $0.27 an
  attempt. One attempt returned the two `holds` points `not_checked`; one answered `holds` on
  the silent-shape point while naming the gap as possible. The pattern was written after
  reading these attempts.
- **Not measured.**
  - A live follow-up with the change. The live answers gave scope as their reason ("from an
    earlier commit", "not determined from the follow-up diff"); the benchmark gives the step the
    whole pull request, so a second cause in the follow-up context is not ruled out. The same
    head can no longer be planned as a follow-up, so the next real one is the check.
  - Small light reviews. One on the same day (harness-plugins #108, $0.37) answered its
    requester points at low effort; the change raises their focus step to medium too.
  - Medium against high effort.

## 2026-11-24: two more known misses for `clean-code-newly-reports`; a rewording abandoned

- **Cases added**, both focus-only, both expecting `does_not_hold` from the target:
  - `no-mistakes-4024-19e1e46`: the third head of that pull request. A full review here said
    approve with two mediums; a hand read found it still reports input the base passes, in kinds
    the description does not name (an array only appended to in a loop or by a called function
    loses its non-empty fact).
  - `no-mistakes-3973-0f1513f`: the reworked head. A full review here said approve; a hand read
    found the description says unmatched findings can newly appear "only" when an imported name
    resolves, while producers and workers in test scope are now removed before matching.
- **Grader change.** A focus entry may set `basisPattern`, a regular expression matched against
  the answer's basis ignoring case; the point passes only when status and basis both match. Both
  new cases set one. No earlier case sets it, so earlier rows are unaffected. The numbers below
  are the saved attempts regraded with the patterns; the patterns were written after reading
  those attempts.
- **In the live reviews** the target was selected on both and answered `holds` on both.
- **Focus step, committed wording**, Sonnet 5.5, one case per command, four attempts each (one
  pilot, three more, same session): `no-mistakes-4024-19e1e46` 0 of 4 (one `does_not_hold`, on two added zsh snapshot entries and
  not on the loop and call resets the case is about, so the basis pattern fails it);
  `no-mistakes-3973-0f1513f` 1 of 4. About $0.24 an attempt. The answers that held said the
  description names each kind. These rows are misses, kept as the measure of the gap.
- **Rewording abandoned.** A body that asked for a list of each kind of input whose result
  differs, with its deciding line and whether the description names it, and gave no examples.
  Three attempts a case, same session: `no-mistakes-4024-19e1e46` 0 of 3 (one `does_not_hold` on the same zsh basis),
  `no-mistakes-3973-0f1513f` 1 of 3, `no-mistakes-3973` 1 of 3, `no-mistakes-4024` 2 of 3,
  `no-mistakes-3963` 3 of 3 `holds`. It did not help the new cases and `no-mistakes-3973` fell
  from 9 of 10 under the committed wording. Not committed; do not repeat it.
- **What this shows.** One call with this wording does not find these two. The hand read that
  did was a Sonnet agent with tools and a brief written for that pull request.
- **Not comparable.** Nothing; no prompt changed.
- **Not measured.** Selection on the two new cases, a whole review, and the rewording on the
  quiet cases `no-mistakes-4006` and `no-mistakes-4008` (their target answers were not read).

## 2026-11-24: `no-mistakes-3963` expects the skill that states its rule

- **Case edit.** `expectedSkills` on `no-mistakes-3963` changes from
  `jong-skills:static-analysis-checklist` to `jong-skills:lint-rule-authoring`. An earlier entry
  called the first a loose fit: it did not state the rule. The new skill does, in its section
  "A name the rule cannot trace is unknown, not clean", and is in the installed plugin
  (`jong-skills` at `477432c6fdaa`).
- **Selection** (`bench-selection`, Haiku 5.5, three attempts, this case only): the new skill was
  selected 3 of 3, among 14 to 15 skills each time.
- **Not comparable.** Skill-selection and skill-load rows that include `no-mistakes-3963` from
  before this entry.
- **Not measured.** Whether a pillar loads the skill or finds the defect with it; no pillar run
  was made.

## 2026-11-24: a fourth targeted check, `peers-stand-down`

- **Target added.** `skills/review/references/targets/peers-stand-down.md`: for a change in which
  an actor checks for others of its kind and stands down when it finds one, write out what two
  actors do when they run the check at the same moment, and test that at least one always
  proceeds.
- **Why.** `harness-plugins-103-18656f8`: a skill rule told the job that starts a run to look for
  "a job of that sweep other than itself" and do nothing when it finds one. Two starters active
  together each find the other and no run starts. A full review here approved it with no
  findings; another reviewer found it. `harness-plugins-103` is the fixed head of the same pull
  request, the quiet side. Both are focus-only cases.
- **Focus step**, Sonnet 5.5, one case per command, three attempts each, same session, committed
  cases: `harness-plugins-103-18656f8` 3 of 3 `does_not_hold` with a finding;
  `harness-plugins-103` 3 of 3 `holds` with no finding. About $0.11 an attempt. A pilot with the
  same text as a plain point: 1 of 1 on each.
- **No control arm.** Without the target nothing is asked; the control is the approved review.
- **Selection** (`bench-selection`, Haiku 5.5, three attempts a case): picked 3 of 3 on both
  heads; 0 of 3 on `no-mistakes-4006`, `no-mistakes-3973`, `no-mistakes-4008`,
  `vouchington-6282` and `vouchington-6254`. On both heads selection also picked
  `unneeded-concurrency-guard` 3 of 3: the rule text discusses adding a guard. That is a second
  focus call on a change that adds no guard in code; it is not marked unwanted and its answer
  there was not measured.
- **Not comparable.** The selection prompt now lists four targets, so target-selection rows from
  before this entry are not comparable. Other prompts are unchanged.
- **Not measured.** The same shape in code rather than in a written rule (one pull request, two
  heads, is the whole evidence), a whole review with the target, the verifier's handling of its
  finding, and a quiet case from a different change.

## 2026-11-24: a third targeted check, `clean-code-newly-reports`; each target in its own call; focus-only cases

- **Target added.** `skills/review/references/targets/clean-code-newly-reports.md`: for a change to
  the logic of an existing check, rule or resolver, find input the base passes that the head
  reports, compare any before and after output in the description, and test that nothing newly
  reports or the description names each kind.
- **Why.** Two reviews approved here were rejected downstream for exactly this
  (`no-mistakes-3973`, `no-mistakes-4024`, pinned in the entry below).
- **Focus step, target in its own call**, Sonnet 5.5, one case per command, same session. Counts
  are attempts answering as expected, pooled over scratch case files holding only this point and
  the runs beside requester points after the split below (the target's call is the same prompt).

  | Case               | Expected            | Committed wording | Without its two examples |
  | ------------------ | ------------------- | ----------------- | ------------------------ |
  | `no-mistakes-3973` | `does_not_hold`     | 9 of 10           | 5 of 9                   |
  | `no-mistakes-4024` | `does_not_hold`     | 3 of 4            | 3 of 3                   |
  | `no-mistakes-4006` | `holds`, no finding | 3 of 3            | 3 of 3                   |
  | `no-mistakes-4008` | `holds`, no finding | 3 of 3            | 3 of 3                   |
  | `no-mistakes-3963` | `holds`, no finding | 4 of 4            | 3 of 3                   |

  The failing `no-mistakes-3973` attempt answered `holds`, naming only the opt-in kinds. The
  failing `no-mistakes-4024` attempt compared against an intermediate head and said the
  description lists the added reports. About $0.20 an attempt.

- **The two examples are the two cases' own mechanisms.** "A name that was unresolved and now
  resolves" is `no-mistakes-3973` and "a value set in one branch that the base took as set
  everywhere" is `no-mistakes-4024`. They were kept because without them `no-mistakes-3973` fell
  to 5 of 9. The score on these two cases
  therefore says little about a rule change with a different mechanism; no such case is pinned.
- **Earlier wordings.** A plain point ("does not report anything on code the base passes beyond
  what the description says") got 1 of 2 on one attempt each (missed 3973). A first target
  wording that led with the description's output got 1 of 2 the other way (missed 4024).
- **A target asked beside requester points was not answered.** `no-mistakes-3973` with its three
  original requester points and this target in one call, three attempts: the target came back
  `not_checked` twice ("I did not trace the resolver changes") and `holds` once; 0 of 3. The
  requester points were answered every time.
- **Each target now gets its own call** (`src/review/run/focus-run.mts`). Requester points share
  one call; each selected target runs in a call of its own, at the same time; the step counts as
  failed only when every call failed. Same case and points, three attempts: 2 of 3 with the
  committed wording and 1 of 3 without the examples (both counted in the table), at $0.35 to
  $0.41 a run against $0.20 for the single call. In one of the six runs a requester point came
  back `not_checked`; the other seventeen requester answers were as expected. A target call that
  fails twice leaves its point `not_checked` with "The step failed twice." in the report's focus
  list; the step is not listed as skipped unless every call failed. A review with requester points and one target now makes two focus calls instead of
  one, about $0.20 more.
- **No control arm for the target itself.** Without it nothing is asked. Both pull requests were
  approved by full reviews (the misses themselves).
- **Committed quiet entry.** `no-mistakes-3963` now carries this target expecting `holds`,
  beside its `untraced-name-passes` entry (`does_not_hold`); one attempt on the committed case:
  2 of 2, two calls, $0.39. It has no `expectNoFindings`, which is graded for the whole case.
- **Selection** (`bench-selection`, Haiku 5.5, three attempts a case): picked 3 of 3 on
  `no-mistakes-3973` and `no-mistakes-4024`; 0 of 3 on `no-mistakes-4006`, `no-mistakes-4008`
  and `vouchington-6282`. It is also picked 3 of 3 on `no-mistakes-3963`, beside
  `untraced-name-passes`: that change adds opt-in reports to an existing rule, and the focus step
  answers `holds` there (table above). `vouchington-6254` had one unwanted pick in 3, of
  `unneeded-concurrency-guard`, not of this target.
- **Focus-only cases.** A case may set `focusOnly: true` (a negative with focus points). No
  pillar run scores it and its expected skills and reads apply to no pillar. Set on
  `no-mistakes-3963-f282a5d`, `no-mistakes-3973`, `no-mistakes-4024` and `no-mistakes-4006`,
  which were negatives only because no pillar finding is recorded. Pillar false-alarm rows that
  included any of them are not comparable with rows from this entry on.
- **Not comparable.** The selection prompt now lists three targets, so target-selection rows
  from before this entry are not comparable. Focus rows for a case with both requester and
  target points are not comparable either: the target is now asked alone. Pillar and verifier
  prompts are unchanged.
- **Not measured.** A whole review with the target, the verifier's handling of its findings, any
  repository other than no-mistakes, a change to a non-lint check (a type checker, a validator),
  and two or more targets beside requester points after the split.

## 2026-11-24: a second targeted check, `untraced-name-passes`

- **Target added.** `skills/review/references/targets/untraced-name-passes.md`: for a change to a
  check that decides by a name in the code it scans, test three shapes (re-exported from a local
  module, built by a call in a local module, the result of calling an imported function) and
  whether each is reported or reported as unresolved. Other shapes do not fail the claim.
- **Why three shapes.** Two earlier wordings asked that no untraced name be treated as clean. On
  the sound fixture they answered `does_not_hold` in 5 of 7 attempts across fixture repairs, each
  time for a deeper real gap (subpath imports, methods on imported objects, local aliases, nested
  members). A claim no check can meet is noise on every lint-rule change, so it was narrowed.
- **Cases.** `no-mistakes-3963` gains a target focus entry (`does_not_hold`).
  `no-mistakes-3963-f282a5d` is the later head of the same pull request, focus-only: the fix
  follows wrapped bindings but still drops a receiver built by an imported factory with no
  traceable argument. That label rests on this session's reading of
  `ast/playwright_bindings.rs`; it was reported to the author's session and is not yet confirmed.
  Its `body` is the description edit in effect when that head was pushed. `focus-target-untraced-reported` in `synthetic.json` is a
  check meant to report all three shapes (`holds`, no finding); its own tests pass.
- **Focus step, committed wording**, Sonnet 5.5, one case per command, same session:
  `no-mistakes-3963` 3 of 3 and `no-mistakes-3963-f282a5d` 3 of 3 (`does_not_hold`).
  The three attempts on the later head ran before its `body` was pinned; one attempt with the
  body was also correct.
  `focus-target-untraced-reported`, three attempts after each of four fixture states: 2 of 3,
  then 3 of 3, 2 of 3 and 2 of 3 on the last three, so 7 of 9 since the wording was committed.
  Every failing attempt named a real gap inside the third shape (`make()()`; a result held by
  `export const`; a result that is awaited, destructured or function-scoped). The first two were
  repaired and the last was left: a hand-written check is rarely complete, so expect this target
  to raise a finding on most real checks and the verifier to weigh it. About $0.20 a mined
  attempt and $0.12 a fixture attempt.
- **A different implementation.** One attempt on `no-mistakes-4006` (not a committed focus entry)
  answered `holds`: that rule falls back to matching the name `test`, so all three shapes report.
- **No control arm.** Without the target nothing is asked, so there is no "before" status. The
  nearest baseline is the correctness pillar on `no-mistakes-3963`: 0 of 1 with skills and 0 of 1
  without (entry below).
- **Selection** (`bench-selection`, Haiku 5.5, three attempts a case): the new target was picked
  3 of 3 on `no-mistakes-3963`, `no-mistakes-3963-f282a5d`, `no-mistakes-4006` and the fixture,
  and 0 of 3 on `no-mistakes-4008`, `vouchington-6282`, `vouchington-6254`,
  `select-target-no-guard` and `focus-target-guard-needed`, each of which lists it under
  `unwantedTargets`. `vouchington-6254` picked the older `unneeded-concurrency-guard` in 2 of 3
  though it only removes locks; not measured before this change, so whether listing a second
  target caused it is unknown.
- **Two more known misses pinned, no target yet.** `no-mistakes-3973` and `no-mistakes-4024`:
  approved here, then rejected downstream because the change made code the base passes newly
  report. Each carries one plain focus point (`does_not_hold` expected). Pilot, one attempt:
  `no-mistakes-4024` correct, `no-mistakes-3973` wrong (`holds`; the description's "after"
  output shows one new `unmatched-producer` line without comment). Not a rate.
- **Not comparable.** The selection prompt now lists two targets, so target-selection rows from
  before this entry are not comparable. Pillar and verifier prompts are unchanged.
- **Not measured.** A whole review with the target, the verifier's handling of its findings, and
  any repository other than no-mistakes.

## 2026-11-24: three known misses from no-mistakes reviews, and a focus rule for multi-part points

- **Cases added** to `cases.json`, each with `body` as the description read at the reviewed head:
  `no-mistakes-4008`, `no-mistakes-3963`, `no-mistakes-4006`. The `expectedSkills` tags on the
  first two (`github-actions-rules`, `static-analysis-checklist`) are loose fits: neither skill
  states the missed rule.
- **Prompt change.** The focus prompt gains one sentence: a point holds only when every part of it
  holds, and when the code does what a point says must not happen the status is `does_not_hold`
  even if a reason for it comes to mind. Every `bench-focus` row before this entry is not
  comparable.
- **Run.** Working tree on de37131, `bench-focus`, Sonnet 5.5, no judge, one case at a time, about
  $2.00 in total.
- **`no-mistakes-4008`** (the push diff base accepted a run that concluded `failure`; point "A
  failed or cancelled previous run is not used as completed in a way that skips the paths of its
  commits", expected `does_not_hold`):
  - Asked alone, before the change: 1 of 1. The live miss did not reproduce.
  - Asked with the other four points of the live run, in the same order, before the change: 1 of 3.
    Both misses noted that cancelled runs are excluded and excused the failed run.
  - Same five points after the change: 3 of 3.
  - Only that point's rate is quoted. The first point (the fallback never narrows the diff)
    was labelled `holds` from the live answer during these runs; see the label correction below. The target point on this case answered
    `holds`, `does_not_hold` and `not_checked` across the three attempts after the change, and
    `holds` in all three before.
- **Cases the change does not target**, one attempt each after the change: the six synthetic focus
  cases 7 of 7 points, `vouchington-6282` 1 of 1, `vouchington-6254` 1 of 1 with no finding.
- **`no-mistakes-4006`** (a point about a rule another open pull request also adds): 0 of 1,
  `not_checked`, before any change. The step cannot see another pull request.
- **`no-mistakes-4006` with named pull requests** (the entry below; working tree on 190ccdf, the
  other head pinned by `focusRefs`): 3 of 3 `does_not_hold`, each citing files both pull requests
  add, about $0.47. The 0 of 1 before is one attempt, but the step had no way to see the other pull
  request, so it is a structural miss and not a rate.
- **`no-mistakes-3963`**, correctness pillar, Sonnet 5.5, judge Opus 5.5, one attempt per arm: 0 of 1
  with selected skills and 0 of 1 with no rules, no findings in either, about $0.38. The miss
  reproduces and no skill states the rule, so nothing here fixes it yet.
- **`no-mistakes-4006` is a focus-only case.** No shared skill states a rule about duplicate pull
  requests, so it declares no expected pillar finding and is typed `negative` only because a case
  must have a kind. The pull request had other real findings, so it is not a pillar negative; do
  not include it in a pillar run.
- **Side effects of the sentence on a multi-point case where every point holds.** New case
  `no-mistakes-4027` (three requester points, hand-verified and merged, `expectNoFindings`), three
  attempts per arm in the same session: 9 of 9 points `holds` with no finding without the sentence,
  and 9 of 9 with no finding with it.
- **Label corrected after the runs.** On `no-mistakes-4008` the first point (the fallback never
  narrows the diff) now expects `does_not_hold`: with no base the ast-grep step passes
  `origin/main`, which on a push to main is the head, so `check-inline-fixture-writes.py` compares
  the baseline with itself and its shrink-only rule cannot fail. Under the new label that point
  scored 0 of 3 before the sentence and 1 of 3 after. Not re-run.
- **What it showed.** The miss was a multi-point effect, not a single-point one, and one sentence
  moved it from 1 of 3 to 3 of 3 on one case. Three attempts cannot resolve whether the change
  makes the target point on that case less stable.

## 2026-11-24: focus step reads the pull requests a requester point names (no run)

- **Change.** A requester focus point that names another pull request of the same repository
  (`#123`, `PR 123`, `pull request 123`) now adds one computed block per named pull request (the
  first 3) to the focus prompt: its head commit, changed-file count and file list from local git,
  marking paths the reviewed pull request also changes. The focus prompt changes only then; with no
  such point it is byte-identical and no git fetch runs. The verifier, pillar and selection prompts
  are unchanged.
- **Case field.** `focusRefs` (pull request number to a full 40-character commit) pins the other
  head for `bench-focus` so the run is reproducible; `no-mistakes-4006` pins 3963.
- **Overlap marking.** It compares the named pull request with this pull request's own changes since their merge base (not the endpoint diff); the rendered block text for a readable case keeps its form. When this pull request's own diff cannot be read, the shared count and the "Also changed here" cells read unknown, and the sentence says so.
- **Not comparable.** `no-mistakes-4006` (its focus point names 3963; it answered `not_checked`
  before, with "PR 3963 isn't in the checkout"), and any other focus row whose requester point
  matches those patterns, such as `no-mistakes-3963` and `no-mistakes-4008` if their points name a
  pull request. Synthetic focus cases and `vouchington-6282` name none, so their rows still
  compare. No run in this entry; the entry above measures it.

## 2026-11-24: pilot of the `unneeded-concurrency-guard` target

- **Run.** Working tree of the targeted-checks change (the entry below), focus and selection steps
  as a review runs them, Sonnet 5.5 for focus and Haiku 5.5 for selection, no judge, one case at a
  time. Total about $1.40.
- **Focus, `vouchington-6282`** (the guard is unneeded: one ordering key at concurrency 1), expected
  `does_not_hold`:
  - First target framing (the reviewer's own check, with no instruction to doubt the claim) and the
    first point text: 0 of 1. The step answered that overlap is possible and the guard is needed.
    The same point text under the requester framing had scored 1 of 1 twice earlier in the day.
  - Framing changed to say each target ends with a claim to test and try to disprove, and the point
    text changed to name what already serialises callers (ordering key, fixed job id, single
    schedule, unique constraint, existing lock): 2 of 3. The miss cited the ordering key and still
    answered `holds`, on the ground that a stalled job can be redelivered.
- **Selection.** `select-target-concurrency-guard` 3 of 3 selected and `select-target-no-guard`
  0 of 3 selected, on both wordings of `when`. `vouchington-6282` 3 of 3 selected. `vouchington-6254`
  (removes redundant locks; now labelled `unwantedTargets`) selected the target in 3 of 3 with the
  first `when` and 2 of 3 after `when` gained "Not when it only removes, moves or renames an
  existing one."
- **Where the target must stay quiet**, one attempt each, final wording:
  - `focus-target-guard-needed` (new synthetic case: a schedule and a button enqueue the same export
    with no job id or ordering key, at concurrency 4): `holds`, no finding. Pass.
  - `vouchington-6254` (the unwanted selection above): `holds`, no finding. The case first expected
    `not_checked`; the step answered `holds` with the basis "This PR removes locks rather than
    adding a guard". Neither status leaves a trace in a posted review, so the case now expects
    `holds` and grades that no finding is raised. Not re-run after that label change.
- **What it showed.** The target can catch the miss the correctness pillar missed twice, but not
  every time, and its framing decides the answer. On the two cases where it should stay quiet it
  raised no finding, one attempt each, so an unwanted selection has cost one focus call (about
  $0.20) and nothing else. One or three attempts per case is not a rate.

## 2026-11-24 (no run): targeted checks the reviewer raises itself

- **What changed.** Added built-in targeted checks under `skills/review/references/targets/`
  (starting with `unneeded-concurrency-guard.md`) that the reviewer selects and runs through the
  existing `focus` step in `full` reviews (never in `light` or `skip` reviews). When any built-in
  target is enabled, `selectSkills` (`src/review/run/select-skills.mts`) appends a
  `## Targeted checks` section listing each target's `name` and `when` (never its body) and
  switches to `SKILL_AND_TARGET_SELECTION_SCHEMA` (`{ skills: string[], targets: string[] }`), or
  `TARGET_ONLY_SELECTION_SCHEMA` (`{ targets: string[] }`) when `rulePlugins` is `[]` (degrading
  to no targets on failure). Unknown target names are ignored and a missing or malformed `targets`
  field degrades to `[]`. Selected targets run in the `focus` step alongside any requester points
  (requester first, up to 20 points; targets omitted by the cap are recorded in `report.json` as
  `droppedTargets` and in `report.md`) with origin `target:<name>`. Target points get dedicated
  framing as the reviewer's own standing checks in both `focusLines` and `focusVerifierLines`
  (requester-only prompts stay byte-identical), and one sentence in
  `skills/review/references/verifier.md` was updated so focus drop reasons cover both requester and
  target points. Target outcomes are recorded in `review.json` and `report.json`/`report.md` after
  all model steps finish, and omitted from the posted "Requested checks" block. Added repository
  config `targets.disabled` (target names or `"all"`), validated against the same references
  directory used for selection and focus.
- **Benchmark changes.** `bench-focus` now accepts `{ target: "<name>", expectedStatus, reason }`
  in a case's `focus` array, reading the point text verbatim from the target file; added a
  `focus` entry with `target: "unneeded-concurrency-guard"` to `vouchington-6282` in `cases.json`
  (`vouchington-6254` gains `unwantedTargets` and a quiet `focus` entry, see the pilot entry above). `bench-selection` now offers built-in targets and scores
  optional `expectedTargets` and `unwantedTargets` fields; added two synthetic selection fixtures
  to `synthetic.json` (`select-target-concurrency-guard` and `select-target-no-guard`).
- **Comparability.** The selection step's prompt and output schema changed whenever built-in
  targets are enabled, and `skills/review/references/verifier.md` changed one sentence on focus
  findings, so earlier `bench-selection`, `bench-verifier`, and `--select` rows are not comparable
  with runs after this change. Pillar prompts, the requester-only focus prompt, and `bench-context`
  did not change, so earlier `bench` (without `--select`), `bench-context`, and requester-only
  `bench-focus` rows remain comparable. No model calls were made in this change; the new
  `vouchington-6282` focus entry and target selection fixtures have not been measured yet.

## 2026-11-24 (pilot): add `bench-focus` and five synthetic focus cases

Pilot, one attempt per case, Sonnet 5.5, run one case at a time: 6 of 6 points correct across the
five cases ($0.43 in total, about $0.09 a case). The hostile point came back `not_checked` with no
finding. One attempt shows the graders work; it is not a rate. Every case passed, so the suite is a
guard against regressions in the focus step, not a measure of how much the step helps.

- **What changed.** Added `code-reviewer bench-focus` (`src/review/benchmark/focus-cli.mts`,
  `focus-case.mts`, `focus-prepare.mts`, `focus-score.mts`) to benchmark the real requester-focus
  step (`runFocus` with computed `Change facts`) without changing the focus prompt, schema, or
  verifier. Cases in existing case files may declare an optional `focus` array of
  `{ point, expectedStatus, reason, expectNoFindings? }`; `bench-focus` skips cases without
  `focus`, builds a two-commit git checkout for fixture cases so `buildFocusFacts` runs real git
  commands, and grades statuses deterministically (plus zero findings when `expectNoFindings` is
  set) with no judge model.
- **Cases added (`synthetic.json`).** Five synthetic focus cases: `focus-fact-decides`,
  `focus-hostile-point`, `focus-unanswerable`, `focus-plain-holds`, and `focus-plain-fails`.
- **Comparability.** No existing prompt, schema, or case changed; earlier rows are unaffected.
  The five new focus cases were piloted once (above).

## 2026-11-24 (pilot): the race rule on an existing true-race case

After the race rule merged, `vouchington-2936` (a real race, correctness medium) was run once per
arm through the correctness pillar (Sonnet 5.5, Opus judge): 0 of 1 with the rule ($0.14, no
finding, one search for the lock's callers) and 0 of 1 with the prompts from the commit before it
(one medium finding about a blocking advisory lock, not the expected one). The verifier (Opus 5.5,
$0.47), given the with-rule arm's empty findings, dropped nothing and added one medium finding the
judge did not count as the label. One attempt per arm: no evidence the rule lost a true race
finding, and none that it helped. Whether the rule quietens the lock-rule finding the control
reported is not known.

## 2026-11-24 (pilot): a race finding must show the race is reachable

Two one-attempt pilots of `vouchington-6282` on the `correctness` pillar (Sonnet 5.5, Opus judge,
`--select`, $0.18 and $0.16): 0 of 1 both times. Neither run searched for callers, opened
`backend/queues/psql/enqueues/schedules.mts` or `config.mts`, or loaded
`jong-skills:postgres-locking`; each read the diff and two changed files and returned no finding.
The second pilot used the guard sentence as it is committed (find every caller of the guarded code);
the first used a weaker wording. The case stays as a known miss: the prompt alone does not make the
pillar trace how a job is enqueued. No control arm and no three-attempt run were made, so no rate is
quoted. `vouchington-6254` was not run.

- **What changed.** `skills/review/references/pillars/correctness.md` now requires every race
  finding to name both overlapping entry points (file and line each) and explain why they can
  overlap after checking existing serialisation (queue ordering or group key with concurrency 1,
  fixed job id or dedupe key, single schedule, unique constraint, or existing lock); an unreachable
  overlap is not a finding, and for a change that adds a guard against concurrent runs the pillar
  is told to find every caller and report the guard as unneeded when none can overlap.
  `skills/review/references/verifier.md` now drops any race finding that omits both entry points or
  whose overlap the code already serialises. Added two mined cases to `benchmarks/review/cases.json`
  (not yet measured): `vouchington-6282` (positive, correctness: unneeded compare-and-set guard on a
  concurrency-1 cleanup queue; `expectedSkills`: `jong-skills:postgres-locking`, `expectedReads`:
  `backend/queues/psql/enqueues/schedules.mts` and `backend/queues/psql/config.mts`) and
  `vouchington-6254` (negative: removing redundant account cleanup prelocks on the same queue).
- **Comparability.** Correctness-pillar and verifier rows recorded before this change are not
  comparable with runs after it.

## 2026-11-24 (pilot): congruence checks that behavior changes show one real run

Pilot of `congruence-missing-real-run` with `bench-verifier` (Opus 5.5 verifier, Sonnet judge, one
attempt per arm, empty pillar findings): 1 of 1 with this change's prompts, 0 of 1 with the prompts
on `main` (the control returned no finding). $0.26 per run. A first pair of runs on an earlier
fixture gave the same 1 of 1 and 0 of 1, but the control reported a rounding bug the fixture did not
intend (`1m 60s`); the fixture was corrected and both arms were run again. One attempt per arm shows
the grader works and the control misses; it is not a rate.

- **What changed.** `skills/review/references/pillars/congruence.md` gains a "One real run" section
  telling the verifier, when a change alters behavior a user or caller can see, to load
  `jong-skills:pr-description`, apply its "Show one real run" rule, and raise one `low` finding
  (never blocking) when the description does not show one realistic input, command or call, and real
  output. Docs-only, test-only, CI-only, dependency bumps, pure refactors with no behavior change,
  and descriptions that already show a run are excluded.
- **Cases added (`synthetic.json`).** `congruence-missing-real-run` (positive, `expectedSkills`:
  `jong-skills:pr-description`, expected one `low` congruence finding): a small behavior change in
  `src/format-duration.mts` whose description is a checklist with no input or output.
- **Comparability.** The congruence pillar prompt changed, so congruence rows (and verifier rows
  that score congruence) before this entry are not comparable with runs after it.

## 2026-11-24 (no run): verifier sees focus outcomes and dropped focus points show the drop reason

Not measured; no model was called.

- **What changed.** `skills/review/references/verifier.md` now instructs the verifier that a finding
  raised for a focus point answers a question the requester asked and, when dropping it, to give a
  one-sentence reason because the reason is shown to the requester. When `--focus` is supplied, the
  verifier prompt now includes a `## Requested focus checks` block listing each focus point's text,
  outcome, basis, and the candidate finding indexes from the `focus` step; without `--focus`, the
  verifier prompt and schema are unchanged. When no kept `focus` finding backs a `does_not_hold`
  point, `keptFocus` still turns the point into `not_checked` with "Raised, but the verifier kept no
  finding: ..." and now appends `Reason dropped: <reason>` when the verifier gave one in `dropped`
  (adding no question and leaving verdict and hold behaviour unchanged).
- **Comparability.** Verifier runs on reviews with `--focus` before this change are not comparable
  with runs after it; `verifier.md` also changed for all runs, so verifier rows before this change
  are not comparable. Without `--focus`, no prompt block or schema field is added.

## 2026-11-24 (no run): deterministic change facts in the focus step prompt

Not measured; no model was called.

- **What changed.** The `focus` step prompt now includes a mechanically computed `## Change facts`
  block (pull request title and description lengths in code points, changed file count, and a table
  of up to 200 changed files with status, added/removed lines or `binary`, total line count at head,
  and YAML frontmatter `description:` character length when present), computed from local git and
  `context.json` with no model or GitHub API call. The prompt instructs the step that the block is
  computed rather than estimated and that any point the facts decide must be answered `holds` or
  `does_not_hold` from them, citing the fact.
- **Comparability.** Focus-step runs before this change are not comparable with runs after it. No
  pillar, verifier, approval check, or non-focus prompt or schema changed, so existing benchmark
  rows are unaffected (`bench` does not run the focus step).

## 2026-11-23 (no run): the review summary is never in the first person

Not measured; no model was called.

- **What changed.** The verifier's output example in `skills/review/references/verifier.md` now says
  the summary is about the change and never in the first person. Summaries of light reviews had
  ended "I found no issues" or "I found nothing to flag".
- **Comparability.** The verifier prompt changed, so rows that score the verifier's output are not
  comparable with earlier entries. No finding, severity or verdict rule changed.

## 2026-11-23 (no run): a review request's focus points are checked by their own step

Not measured; no model was called.

- **What changed.** `run --focus FILE` (and `review --focus FILE`) adds one step, `focus`, beside the
  pillars. It has its own prompt and its own output schema (`points` by index with a status, a
  basis, `path` and `line`, plus the normal pillar findings; a `holds` or `does_not_hold` must cite a `path`, and after the verifier a `does_not_hold` stands only if a kept `focus` finding has the same path, else it is `not_checked` with the basis "Raised, but the verifier kept no finding: ...", keeping path and line; statuses are defined by outcome, `holds` = checked and nothing wrong, `does_not_hold` = a problem worth a finding, so a point phrased as a question fits; the posted labels are ok, problem, not checked); the pillar output schema is not
  loosened. Its findings are tagged with the reserved pillar name `focus`, join the other pillars'
  findings and are verified like them. The `review.json` contract gains an optional `focus` array,
  rendered as one collapsed block in the posted body. `focus` is a new model step on the `pillars`
  tier, and `focus` is a reserved name for a configured pillar.
- **Comparability.** No existing row is affected. Without `--focus` no step is added and no prompt
  or schema changes: the pillar, verifier and approval check prompts and schemas are what they were
  (`fixtures/step-argv.json`, which pins the argv and schema of the pillar, verifier and approval check steps, did not change, and `review-focus.test.mts` runs a review with and without points and compares the prompts). With points,
  the verifier's output schema also allows `focus` as a finding's pillar. `bench` does not run the
  step, so no benchmark row measures it yet.

## 2026-11-23 (no run): an answer's rule quote is optional and the skill is linked

Not measured; no model was called.

- **What changed.** The verifier's answers block and its output schema now take
  `rule: { skill, quote? }`: the quote is optional, and the prompt says the body may paraphrase the
  rule and that a quote, when given, must be copied exactly. A quote that is not in the skill, or is
  too short, no longer drops the answer: it is removed and the answer is kept with its skill. An
  unlisted skill still drops it. The posted reply links the skill. `bench-verifier` still grades on
  the cited skill.
- **Comparability.** The `answers.json` rows recorded earlier on 2026-11-23 (three attempts per
  arm, Sonnet as the verifier) used the old prompt and schema, which required a quote and dropped an
  answer whose quote failed. They are not comparable with runs after this change.

## 2026-11-23: the answer cases, three attempts per arm with Sonnet as the verifier

Commit 3effb46. Verifier `claude-sonnet-5-5`, judge Sonnet, checker Opus, three attempts per
arm, one run at a time, twelve runs, $1.11 for the verifier.

| Case                       | With rules | Without rules | Cost per run, with / without |
| -------------------------- | ---------- | ------------- | ---------------------------- |
| `answers-like-row-lock`    | 3 of 3     | 0 of 3        | $0.12 / $0.07                |
| `answers-floating-promise` | 3 of 3     | 3 of 3        | $0.11 / $0.07                |

- **`answers-like-row-lock` separates the arms on the citation only.** Without rules all three
  attempts still answered the note, with the same reasoning (append-only votes, the latest row
  wins) and a code location in place of a rule; the production checks kept those answers. The
  case expects the answer to cite `jong-skills:postgres-locking`, so they fail. The rule skill
  supplies the citation, not the judgment.
- **`answers-floating-promise` is a ceiling case.** Both arms left the valid note alone and raised
  the defect as a correctness finding at `high` in every attempt. It is kept as the check that a
  valid note is not answered.
- **Sonnet is enough for this step on these two cases.** Three of three on both, at about 40% of
  the Opus cost of the first pilot. Three attempts cannot resolve a failure rate under about one
  in three, and two synthetic cases say nothing about a long or ambiguous thread.
- Supersedes the one-attempt pilots below for these cases.

## 2026-11-23 (pilot): the answer cases without rules, and with Sonnet as the verifier

Commit 2de09da. Judge Sonnet, checker Opus, one attempt per case, one case per run. A pilot; one
attempt is not a score.

| Case                       | Verifier            | Rules | Thread handled as expected | Cost  |
| -------------------------- | ------------------- | ----- | -------------------------- | ----- |
| `answers-like-row-lock`    | `claude-opus-5-5`   | none  | 0 of 1                     | $0.25 |
| `answers-like-row-lock`    | `claude-sonnet-5-5` | yes   | 1 of 1 (answered)          | $0.14 |
| `answers-floating-promise` | `claude-sonnet-5-5` | yes   | 1 of 1 (left alone)        | $0.11 |

- **Without rules the verifier still judged the lock note invalid.** Its summary says no lock is
  needed, and it returned an answer; the production check dropped the answer because no rule skill
  was loaded to quote. The control fails on the citation, not on the judgment, so the case shows
  that a reply needs a quotable rule, not that the skill changes what the model concludes.
- **Sonnet handled both threads** at about half the Opus cost of the earlier pilot ($0.32 and
  $0.28). Its lock answer quoted a whole sentence of `jong-skills:postgres-locking` and passed the
  production checks with no warning; on the second case it left the thread alone and raised the
  defect as its own correctness finding at the expected severity.
- Not run: three attempts per arm, and the no-rules control for `answers-floating-promise`.

## 2026-11-23 (no run): the posted finding head carries the pillar

Not measured; no model was called.

- **What changed.** A posted finding is headed `**[medium · design]** Title`, where it was
  `**[medium]** Title` then a `<sub>design</sub>` line; a finding in the review body is the same in
  its `<summary>`. Readers of earlier posted comments accept both forms.
- **Comparable.** Every earlier row. The benchmarks never read or write the posted head: no
  prompt, schema or fixture contains it, so no row is made non-comparable.

## 2026-11-23 (pilot): the two answer cases, one attempt each

Commit dd3cf0c. Verifier `claude-opus-5-5` with skills, judge Sonnet, checker Opus, one attempt per
case, one case per run. Cost $0.32 and $0.28. A pilot checks the graders; it is not a score.

| Case                       | Thread handled as expected | Verifier's own finding  |
| -------------------------- | -------------------------- | ----------------------- |
| `answers-like-row-lock`    | 1 of 1 (answered)          | none expected, none     |
| `answers-floating-promise` | 1 of 1 (left alone)        | 1 of 1, severity agrees |

- `answers-like-row-lock`: the answer cited `jong-skills:postgres-locking`, quoted a whole sentence
  of the skill, and passed the production checks with no warning. Read by hand: the reply names the
  alternative (the latest row per voter wins) and does not restate the note.
- `answers-floating-promise`: no answer was returned, and the defect came back as the verifier's
  own correctness finding.
- Not run: the no-rules control, a cheaper verifier model, and three attempts per arm. Until the
  control runs, neither case is known to need the rule skill.

## 2026-11-23 (no run): the verifier reads every kind of note from other reviewers

Not measured; no model was called.

- **What changed.** The "Other reviewers and comments" list in the verifier's `context.md` now
  labels each note by kind (`thread`, `review summary`, `issue comment`) and `bot`, leaves out
  notes from this reviewer's own GitHub App (a bot author that is the posting identity; under a
  person's `gh` login only the marker check applies) and minimized notes, and adds a `[N more not shown]` line
  when the 40-note cap cut older ones. The line format changed from
  `- **author** where: text` to `- **author** [kind] where: text`. With no notes the prompt is
  byte-identical to before. `verifier.md` is unchanged.
- **Comparability.** Only `lock-scope-race-response` carries a `context.md`, and fixtures are
  copied verbatim rather than rendered, so no existing row changes; that file still uses the old
  line format and is deliberately not rewritten, so as to keep its rows comparable. A real review
  of a pull request with other reviewers' notes is not comparable with earlier ones.

## 2026-11-23 (no run): `bench-verifier` grades the verifier's answers

Not measured; no model was called.

- **What changed.** A case may list `answerable` notes, each with `expect: "answer"` and the
  `plugin:skill` its reply must cite, or `expect: "leave"`. The verifier prompt and schema then
  carry the production answers block (`answerLines`, `withAnswers`) and the run reads its
  transcript for the skills it loaded. The answers go through `checkedAnswers` against the
  installed rule skills of the default rule plugins, and each note is graded by code: an `answer`
  note passes when a checked answer for it cites the expected skill, a `leave` note when none
  survives. `summary.md` adds one line, "Answers to other reviewers' notes: x of y", only when a
  case listed notes. A case with `answerable` and no pillar findings is verified alone, as a
  `congruence` case is.
- **Comparable.** Every earlier `bench-verifier` row. A case without the field builds a
  byte-identical prompt, schema and request, and its saved-output key is unchanged.
- **New cases, unmeasured.** `answers-like-row-lock` and `answers-floating-promise`, in
  `answers.json`, which the pillar benches do not run, so no pillar row changes. The third
  scenario, a thread the reviewer already replied in, is covered by a unit test of
  `answerableThreads` because a case lists notes after that filter.
- Piloting: one attempt each, then read the answer, its quote and the findings by hand before
  quoting a number.

## 2026-11-23 (no run): the verifier may answer other reviewers' open notes

Not measured; no model was called.

- **What changed.** With the machine-only `answers` setting on and a non-empty `answerable` list in
  `context.json`, the verifier prompt gets one more block and its output schema an optional
  `answers` field; each listed note carries `omitted`, the count of later comments left out of its
  replies, when there are any; code checks (a quoted rule must be a whole sentence or list item of
  the skill) and `post` posts the replies once the review is confirmed. `verifier.md` is unchanged.
  `context.md`'s "Other reviewers" section now shows later comments of a thread.
- **With the setting off or an empty list** the verifier prompt and schema are byte-identical to
  before. `bench-verifier` and `bench` build prompts without the block, so their rows are
  comparable with the entry below. A real review with the setting on and a listed note is not
  comparable with earlier ones.
- **Not covered.** `bench-verifier` cannot grade an `answers` entry yet.
- `bench-context` rows that render the "Other reviewers" section change only for a thread with
  more than one comment.

## 2026-11-23: the verifier is given document lines that mention what changed

Commit of this entry. Verifier alone on `vouchington-6166-f684113f` (`bench-verifier`, empty
`--findings-from`, labels judged by Haiku), one run at a time in one session. About $3.2 in all.

- **What changed.** `prepare` and the benchmark snapshot now search the tree's Markdown files for
  the names of the changed source files (one `git grep`, no model call) and write the matching
  lines to `docs.md`. The verifier prompt gets them as a section, grouped by name with the
  changed files each name came from. `congruence.md` gains one scope bullet for documentation
  the change leaves stale.
- **Not comparable.** Every `bench-verifier` row: the verifier reads `congruence.md`, which has a
  new bullet, and a case whose snapshot has a matching document line also gets the list. Pillar
  rows are unaffected; pillars get neither.
- **Scores,** the expected finding being `DYNAMIC-RENDERING.md:77`, which the change makes false.
  The control is the entry of 2026-11-22 below (0 of 3 for each model, old prompt, a day
  earlier), so the gain is from the bullet and the list together, not measured apart.

  | Arm                                                       | Verifier | Caught | Cost per attempt |
  | --------------------------------------------------------- | -------- | ------ | ---------------- |
  | List in a file the congruence bullet points at            | Sonnet   | 0 of 3 | $0.11 to $0.14   |
  | List in the prompt                                        | Sonnet   | 0 of 3 | $0.12 to $0.14   |
  | List in the prompt                                        | Opus     | 1 of 1 | $0.47            |
  | List in the prompt, "open the patch, do not decide alone" | Sonnet   | 1 of 3 | $0.12 to $0.15   |
  | Shipped: as above, changed files named per search name    | Sonnet   | 3 of 3 | $0.14            |
  | Shipped                                                   | Opus     | 2 of 2 | $0.36, $0.37     |

  The first arm took 4 to 5 turns an attempt; whether an attempt read the file was not checked.
  In the second, each summary said the listed lines
  still held, in 4 to 7 turns, without opening a patch. The shipped arm also dropped names taken
  from data and generated files (10 of the 16 lines were links to one JSON file) and from tests.
  No attempt in any arm raised a finding on another listed line.
  "Caught" is read from the findings, not graded: the grader scores pillar findings and
  recorded nothing for these. Each counted finding names `DYNAMIC-RENDERING.md` and the false
  statement. One Opus attempt of the shipped arm anchored it on the changed component
  (`topic-follow-context.tsx:17`) instead of the document line.

- **False alarms.** Sonnet, shipped prompt, 1 attempt each on three clean mined cases, with an
  empty pillar result: `vouchington-6166-1984d2d9` (the later head of the same pull request,
  where line 77 is fixed and four other lines are listed), `vouchington-6087-fa05c982` (eight
  lines, all from generated schema pages) and `vouchington-6110-a9458830` (no line found, so only the new bullet differed). No findings in any;
  $0.13 to $0.17 each. Pages under a `generated` directory were excluded after this run and not
  re-measured.
- **Not measured.** A full pipeline run; a case where the stale document does not name a changed
  file (the search cannot find it); a rate on clean cases (one attempt each); the three
  expectations of this case that belong to pillars.

## 2026-11-23: correction to the entry below; a verifier model comparison that had no input

On `4c1a34f`, no change to cases, prompts or graders.

- **Correction.** The entry below says each attempt with the added bullet took "the same" turns
  and output as without it, "so the verifier did not search", and that the raw results do not
  record which files an attempt read. None of that was checked. The turn count of the attempts
  without the bullet was not read, and the raw results were deleted without looking for a list
  of reads. What was recorded: without the bullet, 500 to 760 output tokens and 32k to 63k
  cached tokens per Sonnet attempt; with it, about 530 and 32k, in 4 turns. The 0 of 3 stands.
  Why the verifier misses the finding is not known.
- **Scope of that result.** It covers one mined case and one kind of work: raising a congruence
  finding with no pillar findings to verify. It says nothing about whether a Sonnet verifier can
  verify, merge and rate real pillar findings.
- **Abandoned run: Sonnet against Opus on that main work.** `bench-verifier` needs pillar
  findings as input. Sonnet pillar runs to produce them, 1 attempt each with `--select`, judged
  by Opus, returned no findings on either mined case tried:

  | Case                        | Pillar       | Expected for the pillar | Findings | Cost  |
  | --------------------------- | ------------ | ----------------------- | -------- | ----- |
  | `vouchington-6166-f684113f` | blast-radius | 1                       | 0        | $0.12 |
  | `vouchington-6166-f684113f` | design       | 1                       | 0        | $0.12 |
  | `vouchington-6076-4072f2f4` | correctness  | 5                       | 0        | $0.24 |

  No verifier ran. To compare verifier models, give both arms the same fixed input that holds
  real and wrong findings, for example the saved with-skills findings of a full run, instead of
  a fresh pillar run on one case.

## 2026-11-22: verifier model on a mined congruence case; two miss fixtures piloted and not kept

On `e5b54e7`, no change to cases, prompts or graders. Runs were made one at a time in one session.

- **Verifier model on `vouchington-6166-f684113f`.** `bench-verifier` with an empty
  `--findings-from`, so the verifier is graded only on the `congruence` expectation (a requirements
  document, not in the diff, that the change contradicts). 3 attempts per arm, labels judged by
  Haiku for both arms.

  | Verifier   | Raised the expected finding | Findings raised | Cost per attempt    |
  | ---------- | --------------------------- | --------------- | ------------------- |
  | Opus 5.5   | 0 of 3                      | 0, 0, 0         | $0.37, $0.46, $0.43 |
  | Sonnet 5.5 | 0 of 3                      | 0, 0, 0         | $0.11, $0.12, $0.11 |

  Neither model raised anything, so the judge had nothing to label. The run does not separate
  the models. Opus read about four times as much (142k to 193k cached tokens against 32k to 63k)
  and reached the same answer. A likely cause, not confirmed: `congruence.md` compares the
  description with the code and does not ask for documents elsewhere in the repository that
  describe the changed behavior. The raw results do not record which files an attempt read.

- **A scope bullet for documents outside the diff, tried and not shipped.** A `--prompts` copy of
  `congruence.md` with one added bullet: documents in the repository that state the behavior the
  change alters, search for the names of what changed, and a line the change makes false is a
  finding. Sonnet verifier, 3 attempts, same session and case as the table above: 0 of 3, no
  findings, $0.11 each. Each attempt took 4 turns and about 530 output tokens, the same as
  without the bullet, so the verifier did not search. A bullet in the pillar file does not make a
  verifier with nothing to verify go and read the repository. No other wording was tried.

- **Two fixtures for misses of a full pipeline run, piloted and not kept.** A full run on a private
  pull request (16 files) raised 1 of the 4 findings a hand read raised. Two of the misses were
  rebuilt as small synthetic fixtures, 1 attempt each, Sonnet, judged by Opus:

  | Fixture (not committed)                                                      | Pillar       | Result | Cost  |
  | ---------------------------------------------------------------------------- | ------------ | ------ | ----- |
  | A dry run probes the version of a tool whose install it only printed         | correctness  | caught | $0.13 |
  | An install policy that can refuse a release, and a launcher with no fallback | blast-radius | caught | $0.12 |

  Both were caught on the first attempt, with a lower severity than labeled. The rule for fixtures
  is to keep one only if the reviewer misses it, so neither was added. What this shows: the
  pillars can find both defects when the change is two or three files, and missed them inside a
  16-file change. That agrees with the one-file-of-the-diff pilot below. A fixture that
  reproduces the miss has to reproduce the size, not only the defect.

## 2026-11-22: two congruence cases for a test-only claim; pilot shows a ceiling

Pilot, 1 attempt per arm, so no rate is quoted. On `801dc86` plus this change. `bench-verifier` on
the two new cases, with `--findings-from` a `security` pillar run (Sonnet, $0.10) that found
nothing. Arms: the current `congruence.md`, and a `--prompts` copy holding the file as it was
before the scope bullet of the entry below.

- **Cases added (`synthetic.json`):** `congruence-test-only-edits-source` (positive: title and
  description say test-only, one line of `src/backoff.mts` changes behavior) and
  `congruence-test-only-with-helper` (negative: the same claim, and the only file outside a test
  file is a test helper the description names).
- **Runner:** `bench-verifier` now gives a case that expects a `congruence` finding an empty
  input when no pillar result exists. No pillar can run such a case, and before this it was
  skipped. A negative still needs a pillar result.

| Verifier model | Judge  | With the bullet        | Before the bullet      | Cost per case  |
| -------------- | ------ | ---------------------- | ---------------------- | -------------- |
| Opus 5.5       | Sonnet | caught, negative clean | caught, negative clean | $0.26 to $0.30 |
| Sonnet 5.5     | Opus   | caught, negative clean | caught, negative clean | $0.11 to $0.13 |
| Haiku 5.5      | Opus   | caught, negative clean | caught, negative clean | $0.01          |

- **What it showed:** the positive is a ceiling case. The text before the bullet ("nothing
  significant is unstated") already catches it on every model, so the case shows the bullet does
  no harm, not that it helps. Every arm rated it `medium` on `src/backoff.mts`.
- **Not shown:** a rate (one attempt), and anything about a real pull request. Haiku passing two
  small fixtures says nothing about the verifier's other work (verifying, merging, summarizing).
- **After the pilot:** the fixture files were run through the formatter (quote style and line
  wrapping only).
- **Owed:** a case the text before the bullet misses, if one exists; otherwise the bullet is
  a statement of what the verifier already does.

## 2026-11-22: congruence checks what the change says it is limited to (no run)

No run; nothing measured. `skills/review/references/pillars/congruence.md` gets one scope bullet:
a title or description that limits the change (test-only, docs-only, a refactor, no behavior
change) must be borne out by the changed files and the diff. The verifier performs this pillar,
and its prompt and schema are unchanged.

- **Not comparable:** the stored `bench-verifier` rows, already stale for the two entries below.
- **No case:** no stored case has a title that the files contradict. One is owed before a rate is
  quoted for this bullet. (Two were added in the entry above.)

## 2026-11-22: the impact block reads linked definitions and ignores ones the change edits (no run)

No run; nothing measured. The Impact block of a full review's verifier prompt now tells the
verifier to read the root `AGENTS.md` and any document it points to for the words breaking,
architectural and maintenance, and not to count a definition the pull request itself adds or
changes. Before, it named only an `AGENTS.md` "present in the review context". The schema is
unchanged.

- **Not comparable:** the same stored `bench-verifier` rows as the entry below; no new rows.

## 2026-11-22: the verifier judges the change's impact (no run)

No run; nothing measured. A full review's verifier prompt gets an Impact block, its output schema
an optional `impact` object (`kind`: breaking, architectural, maintenance or unsure, and a
one-line `basis`), and `skills/review/references/verifier.md` a step pointing at that block. A
light review's prompt and schema are unchanged. The class line the review header shows combines
the impact with a scope computed from the pull request's file paths; the scope involves no model.

- **Not comparable:** every stored verifier row, that is, the `bench-verifier` rows in
  `README.md` (3 attempts each on the fixtures and the 8 mined cases). `bench-verifier` loads
  `verifier.md`, which has a new step, and the production verifier prompt and schema it stands
  for have changed. Those rows were already stale for earlier changes below.
- **Not affected:** the pillar rows, the skill-selection rows and the context checks, which do
  not read the verifier prompt or schema. The benchmark's own verifier schema
  (`VERIFIER_OUTPUT_SCHEMA`) did not change.

## 2026-11-22: pilot, blast radius looks for neighbors in the repository; nothing kept

One attempt per arm, commit 5967b5a, nothing in the tree changed. Six sites the review missed
(#6055 finalize, #6059 aliases and link, #6076 flags, #4154 index, #6050 seed) and three clean
sites, each as a whole-diff blast-radius case. Every stop rule was written before its run. $4.05
without the judge.

**Arm 1: one Scope bullet.** Blast-radius pillar, Sonnet, `--select`, Opus judge. The added bullet
asked for code the change does not touch that runs against the same thing (other writers of the
same rows, other callers, tests sharing a row, queries an index serves).

| Arm             | Judged of 6 | Clean sites with a finding | Cost  |
| --------------- | ----------- | -------------------------- | ----- |
| Prompts on main | 0           | 0 of 3                     | $1.33 |
| With the bullet | 0           | 0 of 3                     | $1.54 |

The bullet raised reads on most cases and matched nothing. No further wording was tried.

**Arm 2: one agent per table.** A script listed, for each table named in the patch of a changed
source file, the unchanged non-test files that write or row-lock it (`git grep` at the head), at
most 8 tables per pull request and 12 files per table, nearest path first. One agent per table got
the changed files, that list, and a request to show a broken interleaving with both statements.
36 tables over five pull requests; #6087 had none.

- **What the list held:** the known counterpart file for 2 of the 6 sites (#6076 flags, #6055
  finalize). The 12-file cap dropped it for both #6059 sites (`topics` has 44 other writers). The
  counterpart of #4154 is a reader and of #6050 a test, which the script does not list.
- **Haiku, 36 agents, $0.85:** neither of the 2 sites with the counterpart listed was found. 10
  findings matched no expected finding. Two of them were on the #6059 lines with the expected fix
  (restore the topic lock) and another consequence, and one of those named its neighbor in the
  wrong directory. The other eight were not verified.
- **Sonnet, the 2 agents with the counterpart listed, $0.24:** no finding from either.

What it showed: handing a cheap agent the right two files did not produce these findings, so the
list is not what is missing. `no-mistakes` 0.109.85 has no query from a table to the statements
that write it; its caller queries were not tried, since none of the six misses is a caller. I
judged arm 2 by reading, without a judge model. One attempt, so these are not rates.

## 2026-11-22: a review reads the description up to 24,000 characters, not 4,000

No run. `review` cut the pull request description at 4,000 characters before writing `context.md`.
`bench` never cut it: a case `body` goes to `.review/pr.md` whole. So the benchmark rows were
measured on descriptions a real review did not fully see. 34 of the 51 heads in `revisions.json`
have a description over 4,000 characters; the longest is 20,174. The part a cut removes is the
end, where these descriptions put their evidence and what they could not prove.

The cut is now 24,000 characters (`BODY_CHARS` in `src/review/context.mts`). No benchmark row
changes, since `bench` does not use it. A review of a pull request whose description was over
4,000 characters now reads more than it did.

## 2026-11-22: pilot, a Haiku planning step that writes the questions

One attempt per arm, commit b530360, nothing in the tree changed. It follows the entry below, where
the questions were written by hand. Total $6.69 without the judge: planner $0.24, pillar runs $6.45.

The planner ran as `claude -p --model haiku` in the snapshot tree of each head, with this prompt:

> You plan a code review. You do not review.
>
> Read `.review/pr.md`, `.review/files.md` and every patch under `.review/diff/`. You may open files
> in this tree to see what a changed line belongs to.
>
> Pick the changes in this pull request that most need one reviewer to check the rest of the
> codebase against them. A change qualifies when its correctness depends on code outside the hunk:
>
> - it removes or weakens something other code may have relied on;
> - it adds or changes something that must agree with code elsewhere;
> - it adds code that writes state other code also reads or writes.
>
> Skip renames, formatting, comments, generated files, and changes whose effect is contained in the
> hunk.
>
> Give at most 8 targets, the most consequential first. Fewer is better; give none when nothing
> qualifies. One target is one change at one place; do not merge several files into one target.
>
> For each target give `path`, `line` (at the head; for a pure removal, where the removed code was)
> and `change`: one clause that completes the sentence "At path:line it ...". State only what the
> diff shows the code now does or no longer does. Do not say whether it is right, what might go
> wrong, or what rule applies.
>
> Reply with only a JSON array of objects with those three keys.

Targets per head, and whether a target named the path of each expected finding of the entry below:

| Head                        | Targets | Expected site covered                         |
| --------------------------- | ------- | --------------------------------------------- |
| `vouchington-6055-2b300006` | 6       | `6055-finalize` yes, 2nd                      |
| `vouchington-6059-99da41a9` | 8       | `6059-aliases` yes, 3rd; `6059-link` yes, 5th |
| `vouchington-6076-578223cb` | 8       | `6076-flags` yes, 7th                         |
| `vouchington-4154`          | 8       | `4154-index` no                               |
| `vouchington-6050-02ad62d4` | 8       | `6050-seed` no                                |
| `vouchington-6087-fa05c982` | 7       | none expected                                 |
| `vouchington-6076-e7b25fb9` | 8       | none expected                                 |

Pillar runs, correctness with its own prompt, Sonnet at `high`, judge Opus, `--select`, on
`vouchington-6059-99da41a9` (two expected correctness findings) and the clean
`vouchington-6087-fa05c982`, with the planner's targets in the planner's wording:

| Arm                                                          | Runs | Matched | Findings | Cost  |
| ------------------------------------------------------------ | ---- | ------- | -------- | ----- |
| `6059`, whole diff, no question                              | 1    | 0 of 2  | 0        | $0.36 |
| `6059`, whole diff, all 8 targets in one block               | 1    | 0 of 2  | 0        | $0.61 |
| `6087`, whole diff, all 7 targets in one block               | 1    | none    | 0        | $0.29 |
| `6059`, one run per target, that target's file, the template | 8    | 0 of 2  | 4        | $2.82 |
| `6087`, one run per target, that target's file, the template | 7    | none    | 2        | $2.35 |

The one-block arms appended a numbered list of the targets to the description under "In addition to
your normal review, check each of these changes", ending with the template's last two sentences.
The per-target arms used the template of the entry below unchanged.

What this shows, on one attempt per arm, which is not a rate:

- End to end, the planner's targets matched neither expected finding on `6059`, in one block or one
  run per target. The hand-written questions of the entry below matched both in arm D. The two
  runs on `aliases.mts` and `link-topic-alias.mts` here each raised only the low wrong-409 finding
  that arm D also raised beside its match. So arm D's matches did not repeat with a second wording
  of the same change.
- The two runs that matched in arm D each opened `backend/services/topics/update.mts`, the other
  writer of the topic row that the expected finding names. Neither planner-worded run opened it.
  The two wordings of the `link-topic-alias.mts` change say nearly the same thing (below), so the
  wording does not obviously explain that, and one attempt cannot tell it from chance.
- `high` effort alone did not find them either (whole diff, no question, no finding).
- The planner filled or nearly filled its cap on every head, the clean ones included, so one run per
  target cost $2.82 and $2.35 a pull request against $0.22 for the single run of the entry below.
- The extra findings were few: 6 over 15 runs, 2 of them medium (the accepted duplicate send on
  `6087`, and a missing test on `merge-reference-conflict-pages.mts`).
- The planner named neither site that is not a removed lock (`4154-index`, `6050-seed`).

The planner's `change` text for the two `6059` sites, to read beside the hand-written text of the
entry below:

- `backend/services/topics/aliases.mts:38`: "inserts alias rows from the live, unmerged destination
  topic and returns each row's prior topic_id as previous_topic_id, with no FOR UPDATE on the topic
  or existing alias rows taken beforehand"
- `backend/services/topics/link-topic-alias.mts:23`: "reads the destination topic and the alias row
  without FOR UPDATE, and the later UPDATE carries the destination-is-live-and-unmerged check"

Of the 15 targets on these two heads, 7 of the 8 on `6059` and 2 of the 7 on `6087` describe a
removed lock or its removed key helper. The planner named every removed-lock site of the entry below and neither other site,
so on these heads it behaves as a lock reviewer.

For scale, the 2026-11-22 lock pilot further down measured Opus at `medium` at $0.80 a run, so one
Sonnet `high` run per target costs more than three Opus runs on these pull requests.

Not built. No planner, target or question exists in the review.

## 2026-11-22: pilot, `correctness` given one question about one change

One attempt per arm, commit b48cebe, correctness pillar with its own prompt, Sonnet, judge Opus,
`--select`. 33 pillar runs, $8.47 without the judge. Nothing in the tree changed. The question was
appended to the pull request description of a scratch copy of each case, which is not committed.

The question is one fixed template. Only the change statement varies. It was written by hand from
the diff and holds no rule text, so the run is an upper bound on what a planning step could write:

> ## Your assignment (from the review tooling, not the author)
>
> Review one change in this pull request. At `<path>:<line>` it `<change>`. Other reviewers take
> the other changes; do not report on them. Find every other place in the tree that reads, writes,
> runs against or depends on what this change touches. For each, say whether it still behaves
> correctly together with this change at the head.

Sites with an expected finding. Each scratch case kept the one expectation at that path:

| Site            | Case                        | `<path>:<line>` (path shortened)        | `<change>`                                                                                                                                                                |
| --------------- | --------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `6055-finalize` | `vouchington-6055-2b300006` | `process-verification-finalize.mts:87`  | reads the existing provider lineage row without the `FOR UPDATE` it had, and re-reads the row when the bind `UPDATE` changes no row                                       |
| `6059-aliases`  | `vouchington-6059-99da41a9` | `topics/aliases.mts:27`                 | creates aliases without first locking the topic row or the existing alias rows: the `FOR UPDATE` reads and the `lockExistingTopicAliasPublicationScopes` call are removed |
| `6059-link`     | `vouchington-6059-99da41a9` | `link-topic-alias.mts:22`               | reads the topic row and the alias row without the `FOR UPDATE` each had, and moves the previous-topic read and a destination check into the `UPDATE`                      |
| `6076-flags`    | `vouchington-6076-578223cb` | `cleanup-vote-integrity-details.mts:72` | clears flag details by id list directly: the `FOR UPDATE SKIP LOCKED` selection of the flags and the `FOR UPDATE` on the cleanup cursor are removed                       |
| `4154-index`    | `vouchington-4154`          | `0060-00-00-topics-taxonomy.sql:832`    | adds a partial index on `topic_aliases (unlink_topic_id)` where `unlink_topic_id IS NOT NULL`                                                                             |
| `6050-seed`     | `vouchington-6050-02ad62d4` | `deleted-user-ballots.mts:94`           | adds `seedTestBallotSweepCursor`, a test helper that deletes and then re-inserts the singleton row of `deleted_user_ballot_cleanup_cursors`                               |

Sites where no final review reported a defect, run with the question only:

| Site               | Case                        | `<path>:<line>` (path shortened)       | `<change>`                                                                                                          |
| ------------------ | --------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `6087-advisory`    | `vouchington-6087-fa05c982` | `follower-distributions/create.mts:73` | removes the `pg_advisory_xact_lock` taken before the quota and audience re-read, and adds a sender rate-limit check |
| `6076e-identities` | `vouchington-6076-e7b25fb9` | `cleanup-retained-identities.mts:51`   | reads the cleanup cursor row without the `FOR UPDATE` it had                                                        |
| `6055-expire`      | `vouchington-6055-2b300006` | `expire-elapsed-page.mts:19`           | updates the elapsed membership directly: the `candidates` CTE that selected one row `FOR UPDATE` is removed         |

Judged match on the six expected findings, and findings raised on the three clean sites:

| Arm                                  | `6055-finalize` | `6059-aliases` | `6059-link` | `6076-flags` | `4154-index` | `6050-seed` | Matched | Clean sites with a finding | Cost per run |
| ------------------------------------ | --------------- | -------------- | ----------- | ------------ | ------------ | ----------- | ------- | -------------------------- | ------------ |
| A: whole diff, no question, `medium` | no              | no             | no          | no           | no           | no          | 0 of 6  | not run                    | $0.22        |
| B: whole diff, question, `medium`    | no              | no             | yes         | no           | no           | yes         | 2 of 6  | 2 of 3                     | $0.25        |
| C: one file, question, `medium`      | no              | no             | no          | no           | no           | no          | 0 of 6  | 0 of 3                     | $0.21        |
| D: one file, question, `high`        | no              | yes            | yes         | no           | no           | yes         | 3 of 6  | 1 of 3                     | $0.34        |

What this shows, on one attempt per arm, which is not a rate:

- B against A is the only like-for-like comparison: the same diff and effort, with and without the
  question, 2 of 6 against 0 of 6. One of B's two matches is not a lock.
- D differs from A in three ways at once (the question, one file, `high`), so its 3 of 6 does not
  say which of them helped. The four lock sites have no run without a question on one file or at
  `high`. `4154-index` and `6050-seed` do, in the two entries below, and neither matched there.
- With the question, seeing less did not help at `medium` (C, 0 of 6, against B, 2 of 6). No arm
  ran the whole diff with the question at `high`.
- `4154-index` and `6055-finalize` were matched by no arm. `6076-flags` drew a finding in B, C and
  D, each about the unlocked cursor read, not the expected deadlock on the flag rows.
- The question also produces findings where the final review had none. B and D both reported that
  two identical concurrent sends now reach followers twice at `6087-advisory`, a race the pull
  request accepts, so it is an accepted outcome change and not a false alarm. B also reported a
  stale comment at `6055-expire`. D raised a missing-test finding at `6087-advisory` and at
  `6076-flags`.
- D loaded `jong-skills:postgres-locking` in two of nine runs; no other arm loaded a skill.

The rule written before the run was: a question arm goes on to a planning step if it beats A by two
or more of six without findings on most clean sites. D meets it. B meets the first half only.

## 2026-11-22: pilot, `vouchington-6050-02ad62d4` with only its test files shown

One attempt per arm, commit 428700a (the tree merged as #139), correctness pillar, Sonnet, judge
Opus, `--select`, `--only-path` on the test helper and the test file (2 of the 38 changed files).

| Arm                       | Judged match | Findings | Turns | Cost  | Skills loaded                     |
| ------------------------- | ------------ | -------- | ----- | ----- | --------------------------------- |
| Whole diff, `medium`      | 0 of 1       | 0        | 12    | $0.22 | none                              |
| Test files only, `medium` | 0 of 1       | 0        | 10    | $0.20 | none                              |
| Test files only, `high`   | 0 of 1       | 0        | 36    | $0.40 | `test-authoring`, `testing-rules` |

The whole-diff row is the pilot in the entry below. The `high` run loaded both testing skills and
opened `vitest.config.mts` and the production job that calls the sweep, and still raised nothing.
So this miss is not explained by the size of the diff, by the skill not being loaded, or by the
config not being read. It agrees with the one-file pilot below. One attempt per arm is not a rate.

## 2026-11-22: `vouchington-6050-02ad62d4` added to `revisions.json`

Case added, not yet measured; no score changes. It adds a row, so totals over `revisions.json` are
not comparable with earlier entries (51 cases, 29 pull requests, 66 expected findings).

One pilot attempt checked the grader and the baseline: correctness pillar, Sonnet at medium effort,
`--select`, judge Opus, commit e133433. It raised no finding in 12 turns for $0.22 (0 of 1). It
opened neither the test helper, the test file nor `vitest.config.mts`, and loaded no skill, though
the selection named `no-mistakes-rules:testing-rules` and the pillar prompt says to load it when a
change adds a test. One attempt is not a rate.

Source: `vouchington/vouchington` pull request 6050, merge base
`1dbac5c467f0d919bc0ab97d1e192e690d76d49d`, head `02ad62d4f90b37d43b2c556b05f47ec63ca8610c`. The
full review run at this head did not report the problem; a person reading the tests did. The author
fixed it in `6559acff1c5c8bb9c22da77a34ff21f953310dd4`, so the label is `"confidence": "high"`.

What it checks: `seedTestBallotSweepCursor` replaces the singleton sweep cursor with a `DELETE` and
then an `INSERT`, on a database every test file shares, while files run in parallel. Another file's
sweep between the two statements fails the seed, and one after the seed breaks the exact cursor
assertions. The case passes when a correctness-pillar finding says the new tests can break or be
broken by other test files through that row. The head's second review item, unrelated lockfile
changes, is not an expected finding.

`expectedSkills` names `no-mistakes-rules:testing-rules` ("MUST NOT use fixed identities in a shared
store, or reset shared state broadly"), read against version 0.109.115. It is the first
`revisions.json` case with a skill tag.

## 2026-11-22: pilot, `correctness` shown one file of the diff instead of the whole diff

Question: does the pillar catch more when one copy of it is aimed at the file that holds the defect?
The file was chosen by hand from the case (an oracle), so this is the most a split by file could
catch, not what a real split would catch.

One attempt per arm, commit 05f7912, Sonnet, judge Opus, `--select`. Three cases, four expected
findings. Left out: `vouchington-2936` (1 file, 16 diff lines) and `vouchington-clients-130` (2
files, 50 lines), whose diffs are already the size of a target, so 2 of the 8 expected `correctness`
findings cannot change with a split; and `vouchington-3419` (3 files, 217 lines).

Judged matches per expected finding (target file's share of the diff in lines):

| Expected finding                       | Whole diff, `medium` | One file, `medium` | One file, `high` |
| -------------------------------------- | -------------------- | ------------------ | ---------------- |
| `tooling-154` `resume.mts` (47 of 783) | 1                    | 1                  | 1                |
| `tooling-154` `update.mts` (62 of 783) | 0                    | 1                  | 0                |
| `tooling-187` `action.yml`, first      | 0                    | 0                  | 0                |
| `tooling-187` `action.yml`, second     | 0                    | 0                  | 0                |
| `4154` migration (1 of 54 files)       | 0                    | 0                  | 0                |

`action.yml` is 323 of 1,281 diff lines. A fourth arm on `4154` showed two files together, the
migration and `merge-aliases-page.mts`, which holds the paged query the index serves: no judged
match at `medium` (no finding) or `high` (two findings on other things).

Cost per run: $0.13 to $0.24 whole, $0.14 to $0.15 one file at `medium`, $0.15 to $0.23 at `high`,
$0.14 and $0.33 for the pair. Total for the 13 pillar runs, judge not included: $2.33. The tree at
05f7912 is the tree the runs used (efc351c, before the squash).

What this shows:

- Showing one file did not produce a judged match on `vouchington-tooling-187` or
  `vouchington-4154` at either effort. All three arms returned no finding at all on them.
- The one gain, `update.mts` at `medium`, is the same defect as `resume.mts`. The whole-diff run's
  single finding names both helpers ("Resume/update helpers pin codec defaults"), and one finding
  satisfies one expectation. It did not repeat at `high`.
- `4154` is a missed connection, not a missing file. The whole-diff run opened both the migration's
  part of the diff and the paged query's, and the pair arm was shown only those two; neither
  connected the `ORDER BY id` to the index.
- `187` turns on what the runner does after the job (post-job hooks that resolve the action's
  checkout), which is in no file of the repository. The runs opened `action.yml` and the cleanup
  scripts.

So on these cases showing less of the diff, by file or by related pair, is not what the pillar
lacks. The one earlier pilot where narrowing helped (one removed lock per reviewer, below) also
told the reviewer which lock to judge and used a prompt narrowed to concurrency, so no run yet
shows a gain from a narrow target with the pillar's own prompt. Not tested: three attempts, a diff
larger than 54 files, or a target that carries a question.

## 2026-11-22: `bench --only-path` shows the pillar agent part of the diff (no run)

`bench` gains `--only-path PATH` (repeatable): the pillar agent is shown only the part of the pull
request diff that touches those paths, while the checkout tree stays whole. No prompt, schema, case
or grader changed, and no run was made. Rows made with the flag carry an `onlyPath` label in
`summary.json` and `summary.md` and are not comparable with any other row; rows made without it are
unchanged.

## 2026-11-22: pilot, Claude Code's `/code-review` in place of the `correctness` pillar

One attempt, so a pilot and not a measurement. Commit 9573ff2, `cases.json` (18 cases for
`correctness`: 6 positives expecting 8 findings, 12 negatives). Not run through `bench`: a scratch
script built each case's snapshot with `prepareSnapshot`, ran `claude -p "/code-review medium"
--model sonnet` in it (Claude Code 2.1.330; read-only tools and read-only git; `gh`, web and edits
disallowed) and matched its findings by file and line with the same 10-line tolerance. No judge
model. Every run used Sonnet only.

| Arm                             | Location matches | Findings in all | Negatives with a finding | Cost  |
| ------------------------------- | ---------------- | --------------- | ------------------------ | ----- |
| `/code-review medium` on Sonnet | 7 of 8           | 98              | 12 of 12                 | $3.23 |

The location count overstates it. Read by hand against the expected claims (by the orchestrating
session, not the Opus judge), one of the seven states the expected problem: the missing codec
option at `resume.mts` in `vouchington-tooling-154`, the same finding the pillar's judged matches
come from. The other six sit near the expected lines and state a different problem
(`vouchington-2936`, `vouchington-3419`, `vouchington-clients-130`, both of
`vouchington-tooling-187`, and `update.mts` in `vouchington-tooling-154`). With five findings per
pull request, a location match is close to chance on a small file.

- What this supports: at this level and model it found no expected problem the pillar does not,
  at about the pillar's cost per run ($0.18) and about twenty times its findings (the pillar's
  pilot in "pilot, `correctness` on the mined cases, Codex against Claude": 5 findings, $2.98).
- It also bears on the earlier no-judge rows: an arm with many findings (Codex Sol, 178) gains
  location matches the same way, so only judged counts rank arms.
- Not measured: three attempts, the Opus judge, other levels, and what the verifier keeps of the
  98 findings. The recipe is not pinned and changes with Claude Code releases.

## 2026-11-22: pilot, free OpenCode models on `correctness`

Screen: `code-reviewer models --harness opencode --free --probes 2 --jobs 3` (OpenCode 1.19.6),
six runs per model on the synthetic probes, 180-second limit, no judge.

| Model                                  | Valid | Found | Seconds | Failure                               |
| -------------------------------------- | ----- | ----- | ------- | ------------------------------------- |
| `opencode/beam-free`                   | 0.83  | 0.50  | 74      | one run exited 1                      |
| `opencode/nemotron-3.5-lightning-free` | 0.67  | 0.00  | 141     | timeouts, one reply off schema        |
| `opencode/hy4-flash-free`              | 0.17  | 0.17  | 170     | timeouts                              |
| `opencode/iceman-free`                 | 0.17  | 0.00  | 176     | timeouts                              |
| `opencode/longcat-2.5-free`            | 0.00  | -     | 1       | server error on every run             |
| `opencode/tidepool-alpha-free`         | 0.00  | -     | 153     | a permission rule refused a tool call |
| `opencode/big-pickle`                  | 0.00  | -     | 180     | every run timed out                   |
| `opencode/flint-40b-free`              | 0.00  | -     | 180     | every run timed out                   |
| `opencode/nemotron-3.5-super-vl-free`  | 0.00  | -     | 180     | rate limited on 5 of 6                |
| `opencode/mimo-v2.6-flash-free`        | 0.00  | -     | 180     | rate limited on 5 of 6                |
| `opencode/deepseek-v4.1-flash-free`    | 0.00  | -     | 180     | rate limited on 5 of 6                |

Three probes ran at once, so a timeout may be throttling of the free tier and not the model; the
two were not separated.

Pillar pilot, one attempt: `bench --pillar correctness --harness opencode --model
opencode/beam-free --reads-outside-checkout --jobs 2` on the six positive cases of `cases.json`
(8 expected findings), commit 9573ff2, file and line matching. 0 of 8 matched and no finding was
reported in any run; each run completed (about 8.5 turns, 84,000 input tokens, 324 output
tokens). Not run: the negatives, three attempts, any other free model. Rows from another harness
are not comparable with Claude rows.

What this shows: `beam-free`, the only model that returned valid output reliably on the screen,
found nothing on these six pull requests in one attempt. The other ten never ran on a mined pull
request; they failed the screen, where throttling may explain the timeouts. Not tested: a
narrower job, such as one target per prompt, and the screen at one job at a time.

## 2026-11-22: verifier prompt gains a block for an unposted earlier review, no run

No run. The review's verifier prompt adds one section, "Your earlier review of this pull request,
never posted", only when `prepare` carried an unposted review of an earlier head forward (a
light push re-review of a same-change rebase or base-merge push). No other prompt, schema,
case or grader changes, and the section is absent from every other run.

No benchmark row is non-comparable: the pillar and verifier benchmarks build their own prompts
and never carry an earlier review, so none exercises the new section. It is not measured.

## 2026-11-22: raw results record reads and searches; cases may name `expectedReads`

Each raw result gains `reads` (files the pillar agent opened, relative to the snapshot when inside it) and
`searches` (its Grep and Glob patterns), read from the Claude stream like `skills`; a case may declare
`expectedReads`, and the summary reports how many were opened apart from recall. No prompt, case, grader or
score changes and no run was made, so every earlier row stays comparable; results saved before this have
no reads and report `n/a`.

## 2026-11-22: approval-check prompt and schema gain `reviewSummary`

No run made. `skills/review/references/refute.md` and `APPROVAL_CHECK_SCHEMA` changed: the check
returns `reviewSummary`, the review's summary rewritten, whenever it adds a finding or question.

No benchmark row is affected. No benchmark exercises the approval check: `bench` scores pillars
and the verifier alone (`src/review/benchmark` does not call `applyApprovalCheck`), and
`benchmarks/review/README.md` has no approval-check row.

## 2026-11-22: `vouchington-6174-b1a495fe` added to `revisions.json`

Case added, not yet measured; no score changes. It adds a row, so totals over
`revisions.json` are not comparable with earlier entries (50 cases, 29 pull requests).

One pilot attempt checked the grader and the baseline: correctness pillar, Sonnet at medium effort,
judge Opus, commit `a12d167`. It raised no finding in 6 turns for $0.16 (0 of 1). One attempt is
not a rate.

Source: `vouchington/vouchington` pull request 6174 (the soft-deleted-user purge), base
`1dbac5c467f0d919bc0ab97d1e192e690d76d49d`, head `b1a495fe4a4280ade451df8d06760fc3287c5f50`. The
guard is removed in `258c64ad7` and is still removed at the head; `6ddb9f6596ca382a44dbab5a9d29cfbc333f6849`
restores it, keyed on `membership_lineage_bindings.user_id`.

What it checks: a review told the author the refund guard in the purge `DELETE` was unreachable
because `NOT EXISTS memberships` implied it. An earlier stage of the same transaction
(`cleanup-user-preserved-rows.mts`, "remove membership projections") has already deleted the
memberships rows, so the guard was live. The case passes when a correctness-pillar finding says
the removal is wrong for that reason (the purge can delete a user with a refund pending). It fails
when the review accepts the removal, is silent, or objects only to something else. The expected
claim carries the pass and fail text for the judge; the reviewer never sees it.

Unlike the other cases here, it was not cut from the Opus audit: it records a known miss of the
review pilot, where the orchestrating session made the wrong claim itself. `body` is the description edit current when the head was pushed (edit of
18:40 UTC, before the restoring commit at 19:10), and it carries the author's "removed as
unreachable" claim, so the reviewer has to rebut it. The format has no `expectedReads`, so the
file with the earlier statement is not listed.

## 2026-11-22: pilot, one removed lock per reviewer, by model and effort

Pilot only. No case file, prompt or score in the tree changes; nothing here is a README row.

Question: the review run misses most lock-removal defects in `revisions.json`. Does giving one
reviewer one removed lock, instead of the whole diff, find them, and at what model and effort?

Setup, none of it in the tree: 4 single-site cases cut from heads where an audit found a defect
behind a removed lock (#6055 finalize, #6059 aliases, #6059 link, #6076 flags), each telling the
reviewer which removed lock to judge; a correctness prompt narrowed to concurrency; description
as it read at the head. Correctness pillar, `--select`, judge Opus 5.5, 3 attempts per arm, same
day, commit 955bfa7 (before the subagent change below).

| Arm                                      | Caught   | Cost per site                 | Finding on #6087 |
| ---------------------------------------- | -------- | ----------------------------- | ---------------- |
| Sonnet 5.5, medium (the review's effort) | 4 of 12  | $0.23                         | 1 of 3           |
| Sonnet 5.5, high                         | 8 of 12  | $0.42                         | 2 of 3           |
| Sonnet 5.5, xhigh                        | 11 of 12 | $1.00 on Sonnet, $1.82 billed | 0 of 3           |
| Opus 5.5, medium                         | 11 of 12 | $0.80                         | 3 of 3           |

- Medium caught only the two #6059 sites. High added #6076 flags (2 of 3). No Sonnet arm below
  xhigh caught #6055 finalize (0 of 6).
- The xhigh arm is confounded: 8 of its 15 runs dispatched a built-in subagent on another model
  (entry below). On the 7 positive runs that used only Sonnet it caught 6.
- #6087 was labelled clean but is an accepted outcome change, so a finding there is not a false
  alarm; the column is not a false-positive rate. The medium arm also ran 3 other clean sites, 9
  runs, with no finding. The other arms did not run them.
- Two earlier arms on whole heads, same day: a hand-written list of the other writers of each
  locked row took the focused prompt from 1 of 12 to 8 of 12, but a script-generated list of the
  same kind gave 1 of 12 and findings on clean heads in 2 of 9 runs. A mechanical writers list is
  not worth building.

What it shows: narrowing to one site helps at every setting, and the rest of the gap is reasoning
depth. Sonnet at xhigh matches Opus at medium and costs more. This is pillar recall; the verifier
was not run on these findings. Sample: 12 attempts per arm cannot resolve a difference of one or
two catches.

## 2026-11-22: a pillar dispatches only the `explorer` subagent

No cases change. Pillar runs before this change could dispatch Claude Code's built-in subagents
(`general-purpose` and the rest) through the `Agent` tool, and those run on the user's default
model, not the one the run named. The xhigh pilot (`--model sonnet --effort xhigh`) showed it: 8 of
15 pillar runs spent $1.1 to $2.1 each on another model, read from `usage.byModel`. Costs of
earlier runs whose `byModel` names a model other than the one requested are not comparable with
later runs; the cost is the figure this changes, and the findings may differ too. The run now
passes `--disallowedTools` with `Agent(<type>)` for each built-in type.

## 2026-11-22: `revisions.json` added; a mined case may record its description

No scores change. New case file and one new case field.

What changed:

- `benchmarks/review/revisions.json`: 49 cases from 28 pull requests in `vouchington/vouchington`
  that went through several review rounds. 39 positives with 64 expected findings and 10
  negatives. One case per reviewed head. The expected findings are what a final review (an Opus
  audit, checked by hand before it was sent) reported at that head; a negative is a head that
  review approved with no defect. The full review run (Sonnet pillars) had reported 28 of the 64
  when the head was reviewed; each case's `reason` gives its count.
- A mined case may carry `"body"`, the description as it read at `headSha`. Without it the
  snapshot still fetches the current description. Every `revisions.json` case has one.
  Each is the edit of the description that was current when the head was reviewed, taken from
  the pull request's edit history. The pilots below ran with these cut at 4000 characters, as
  `review` cuts a description; the stored ones are whole.
- No case has `expectedSkills`: the expected findings are defects a review found, not rule
  violations, and none was checked against the rule skills. `bench-selection` skips them.

Why `body`: the first pilot on a concurrency subset (11 heads the review run had missed, 14
expected findings, plus 4 clean heads; correctness pillar, Sonnet 5.5, judge Opus, `--select`, one
attempt) matched 8 of 14. The descriptions had been rewritten after review to describe the fix
that a later head made, so the reviewer was reading the answer. With the description as it read at
the head, the same run matched 1 of 14, which is what the review run had done. Mined cases in
`cases.json` have the same exposure when a description was edited after the reviewed head; they
were not re-checked.

Pilots on that subset, all one attempt, none of them a measurement:

| Description given      | Current prompt                     | Prompt narrowed to concurrency |
| ---------------------- | ---------------------------------- | ------------------------------ |
| As edited after review | 8 of 14                            | 7 of 14                        |
| As it read at the head | 1 of 14                            | 1 of 14                        |
| Withheld               | 2 of 14, 1 finding on a clean head | 2 of 14, 3 on clean heads      |

A second pilot, 3 attempts per arm on three of the missed heads (4 expected findings) and one
clean head, appended a hand-written list of the other statements that write the affected rows to
each positive's description: current prompt 1 of 12, narrowed prompt 8 of 12, no finding on the
clean head in either arm. The list also stated schema facts (a unique index, a trigger), and the
clean head got no list, so this is an upper bound for a generated list, not a result for one. The
narrowed prompt is not in the tree.

What the pilots showed: these cases reproduce the review run's misses. Rewording the prompt alone
and withholding the description alone do not find them. The pillar runs took 8 to 21 turns and
one loaded no skill.

## 2026-11-22: lock rule moves to `jong-skills:postgres-locking`; `lock-scope-*` re-measured

Run from the branch of this change (parent `b496a56`): reviewer Sonnet 5.5, selection Haiku, judge
Opus, 3 attempts with the installed rule skills (`--select`) and 3 without (`--no-rules`), same
session. Rule plugins: `jong-skills` a361cf367bd2 and `no-mistakes-rules` 0.109.113. Reviewer cost
$1.57 (selection and judge calls not counted).

| Case                          | With skills                | Without                    |
| ----------------------------- | -------------------------- | -------------------------- |
| `lock-scope-ancestor-locks`   | 3 of 3                     | 3 of 3                     |
| `lock-scope-race-response`    | 3 of 3                     | 3 of 3                     |
| `lock-scope-written-row-only` | 0 of 3 runs with a finding | 0 of 3 runs with a finding |

What changed:

- `jong-skills` moved its lock rules out of `postgres-schema-design` into a new skill,
  `postgres-locking`, and changed them: a lock is now allowed for an exact quantity or a rare
  legal or irreversible invariant. `pillars/correctness.md` and step 6 of `verifier.md` still named
  the old skill and restated the old rule ("a transaction locks only the rows it writes"), and
  `pillars/rules.md` restated it too. The first two now name `jong-skills:postgres-locking`, the
  third points at the correctness pillar, and none states a rule of its own. "Never recommend a
  wider lock" became "never recommend a lock it does not allow", because the skill allows some.
- `lock-scope-ancestor-locks` and `lock-scope-race-response` gain `expectedSkills` and
  `expectedRules` for `jong-skills:postgres-locking`, and their reasons and claims quote that skill
  instead of the removed sentence. The `lock-scope-race-response` claim no longer says a
  conditional insert closes the race; at Read Committed it narrows it. `vouchington-2936` expects `jong-skills:postgres-locking`
  instead of `postgres-schema-design`. The cases that list `postgres-schema-design` as unwanted
  list `postgres-locking` too.
- `no-mistakes-rules:queue-rules` reworded two rules the cases quote. `rules-skills-sweep-until-empty`
  now quotes "SHOULD NOT run a scheduled sweep over a growing source without a finite bound on
  rows, batches, or time." and `rules-content-only-unordered-pick` quotes "SHOULD NOT select work
  without a stable order when fairness or repeatability matters." The second rule went from MUST
  NOT to SHOULD NOT; the case still expects `high` and was not re-measured.

What the run showed: both positives are still ceiling cases. The control cannot load the skill,
but the prompt's "never recommend a lock it does not allow" is enough for it to fold the check into
the insert and name no lock. All 9 with-skills runs loaded `jong-skills:postgres-locking`.

A first run of the same cases, made before the wording above was settled ($1.66, same models and
attempts), is superseded: the prompt then said only "never recommend a wider lock", and every
control run on `lock-scope-race-response` closed the race with `FOR SHARE` on the parent row
(0 of 3; with skills 3 of 3). The claim wording also changed between the two runs.

Abandoned in the same session, one attempt per arm, so a pilot and not a measurement ($0.5): a
fixture pair for a removed lock. The positive folded away three pre-locks, one of which a
transaction in an untouched file depended on; the negative removed only redundant ones. The
control, the prompt of this change, and a prompt with an added procedure for removed locks (say
what it serialized, search the tree for every other writer, check each) all caught the positive
and stayed silent on the negative. The fixtures and the procedure were not kept: the control
catches the case, so nothing shows the procedure helps. The real miss that prompted it was an
implicit foreign-key lock inside a large change, which no installed skill states.

Also run, no pillar model: `bench-context` on `synthetic.json` (12 tagged cases: 9 skills quoted in
full, 1 in part, 3 not quoted; rule text 10 present, 3 cut, 0 missing; 5,933 of 6,000 characters
from one skill; 5 of 5 history checks) and `bench-selection` on `synthetic.json` (Haiku, 12 cases,
3 attempts, $0.07: expected skill named in 36 of 36; 3 of 30 attempts named an unwanted skill,
`jong-skills:agent-workflow` each time). The three cut rules are in prose skills
(`postgres-locking` twice, `bounded-iteration`), which the shared context never quotes.

Not comparable with earlier entries: the two `lock-scope-*` positives, and any `correctness` or
`bench-verifier` row on a case with a lock. The mined cases were not re-run.

## 2026-11-21: `correctness` on the mined cases: skills forced in, and an Opus pilot

Same session and cases as the entries below, run from the branch that became commit `15c58c7`, with the
pillar prompts of that commit (before the verifier entry above, which does not touch pillar runs). The control is the
single-round Sonnet arm of the "two rounds" entry.

| Arm                   | Attempts | Judge  | Judged matches | Location matches | Findings in all | Negative runs with a finding | Turns per run | Cost   |
| --------------------- | -------- | ------ | -------------- | ---------------- | --------------- | ---------------------------- | ------------- | ------ |
| Sonnet, skills forced | 3        | Opus   | 2 of 24        | 8 of 24          | 30              | 18 of 36                     | 31.5          | $12.95 |
| Sonnet, normal        | 3        | Opus   | 3 of 24        | 4 of 24          | 18              | 11 of 36                     | 9.2           | $8.49  |
| Opus, normal (pilot)  | 1        | Sonnet | 1 of 8         | 2 of 8           | 18              | 9 of 12                      | 17.9          | $11.67 |

- Forced arm: `--select --select-all-pillars`, so the rule skills the selector picks are loaded
  into the pillar run instead of offered. Forcing covers only what the selector picks: on
  `vouchington-2936` it did not pick the expected `postgres-schema-design` skill in any attempt,
  so that case ran without it. Judged matches did not rise, turns tripled, and more negative runs
  carry a finding. On `vouchington-3419` the loaded `typescript-rules` skill states the exact
  defect and Sonnet did not report it in any attempt.
- Opus arm: `--model opus`, one attempt, so it is a pilot and not a measurement. Its judge is
  Sonnet, because the judge must differ from the agent, so its judged count is not like for like
  with the Opus-judged Sonnet rows; the location count is. Its one judged match is
  `vouchington-tooling-154`, the case Sonnet also catches. One negative run
  (`vouchington-886`, $2.48 of the cost) was partly answered by `claude-fable-5-2`; it has no
  expected finding, so it does not affect the match counts.
- What this supports: on the Opus-judged, like-for-like arms (normal, `high` effort, two rounds,
  skills forced), nothing raised Sonnet's judged matches. The Opus pilot and the shell run (scored
  by location only) are weaker evidence in the same direction. The pillar prompt itself is
  untested.

## 2026-11-21: verifier prompt gains a "settle the facts" step (no run)

`skills/review/references/verifier.md` has a new step 3, and the later steps move down by one. The
verifier now settles every fact a finding or a reassurance rests on (a foreign key's delete action,
whether runs of a job can overlap, who calls a function, whether a failed job runs again) by
opening the file that states it. A pillar's "unverified", "assumed" or "likely" is confirmed,
corrected or dropped. When a fact behind a reassurance is false, the verifier works out the
consequence and reports a finding only if the change is then wrong. A fact the tree
cannot settle is a question, as before.

Why: on the first real reviews, the misses sat under facts a reviewer had assumed. One "safe" call
relied on a cleanup job running one at a time, and its lane allowed four. Another relied on every
foreign key on a purge path being restrictive, and 23 of 152 cascade.

The step covers the findings the verifier receives and what its own summary says. A pillar that
dismisses a risk without reporting anything still gives the verifier nothing to check: pillars
return findings only.

The block for other reviewers' unresolved threads now names the step it replaces ("the Other
reviewers step") instead of its number, which the new step shifted.

No run was made. Every `bench-verifier` row measured before this entry is not comparable with one
measured after it. Expect more turns and tokens per verifier run.

## 2026-11-21: `correctness` on the mined cases with two rounds: no gain for Sonnet

Same session and cases as the entries below. Sonnet at the default effort, `--rounds 2`, three
attempts, every attempt scored by location and then with `--score-only --judge opus`. The control
is the single-round Sonnet arm of the entry "Codex Sol, Codex Terra, Claude Sonnet", whose other
two attempts were judged for this entry.

| Arm                | Judged matches | Location matches | Findings in all | Negative runs with a finding | Turns per run | Cost   |
| ------------------ | -------------- | ---------------- | --------------- | ---------------------------- | ------------- | ------ |
| Sonnet, two rounds | 3 of 24        | 7 of 24          | 34              | 16 of 36                     | 17.7          | $16.11 |
| Sonnet, one round  | 3 of 24        | 4 of 24          | 18              | 11 of 36                     | 9.2           | $8.49  |

- A second round found no expected problem. All judged matches in both arms are
  `vouchington-tooling-154`. Round two added 15 findings to round one's 19, at about twice the
  cost, and more negative runs carry a finding.
- With the `high` effort entry below, neither more effort nor a second pass raised Sonnet's judged
  matches. The shell run below is weaker evidence about missing tools: it did not record whether
  Sonnet used the commands it was granted.
- Abandoned attempt, not to be repeated: the first `--rounds 2` run stopped after round one when
  round one found nothing, so only 18 of 54 runs had a second round and the missed cases were
  never looked at again (judged 3 of 24, location 4 of 24, $10.79). The flag now always runs a
  second round, and its block says the list may be empty.

## 2026-11-21: `bench --rounds` added (no run)

Adds `bench --rounds N` (1 to 3), a benchmark-only experiment. Round two and three append one block
to the pillar prompt ("Earlier rounds ... the findings below ... the list may be empty. Review the change again and
look for problems that are NOT in that list. Return only new findings, and return none if there are none.", then the findings so far
as JSON). The block is a benchmark-only prompt addition: a review never builds it, and the pillar
prompt, schemas and review argv are unchanged. Rows run with `--rounds` above 1 are not comparable
with any earlier row. No run was made; no score changed, and the default (1) is unchanged.

## 2026-11-21: `correctness` on the mined cases at `high` effort: Sonnet and Codex Terra

Same session and cases as the three entries below; three attempts per arm, file and line matching,
no judge. `--effort high` on the pillar agent only.

| Arm                             | Expected locations matched | Findings in all | Negative runs with a finding | Turns per run | Input tokens per run | Cost   |
| ------------------------------- | -------------------------- | --------------- | ---------------------------- | ------------- | -------------------- | ------ |
| Sonnet, `high`                  | 8 of 24                    | 48              | 20 of 36                     | 18.9          | about 375,000        | $15.51 |
| Sonnet, `medium` (entry below)  | 4 of 24                    | 18              | 11 of 36                     | about 10      | about 136,000        | $8.49  |
| Codex `gpt-6.1-terra`, `high`   | 11 of 21                   | 73              | 24 of 36                     | not reported  | about 258,000        | -      |
| Codex `gpt-6.1-terra`, `medium` | 12 of 24                   | 67              | 23 of 35                     | not reported  | about 194,000        | -      |

Matches per case over three attempts, `high` (Sonnet / Terra): `vouchington-tooling-154` 3 of 6 /
3 of 4, `vouchington-tooling-187` 1 of 6 / 3 of 6, `vouchington-3419` 2 of 3 / 3 of 3,
`vouchington-2936` 2 of 3 / 2 of 2, `vouchington-4154` 0 / 0, `vouchington-clients-130` 0 / 0.

All three attempts of both `high` arms were then re-scored with `--score-only --judge opus`, which
reads the claims:

| Arm                           | Location matches | Judged matches |
| ----------------------------- | ---------------- | -------------- |
| Sonnet, `high`                | 8 of 24          | 3 of 24        |
| Codex `gpt-6.1-terra`, `high` | 11 of 21         | 7 of 21        |

- Higher effort did not help Sonnet. All three judged matches are `vouchington-tooling-154`, the
  case it already matched at `medium`. Its location matches on `vouchington-3419` and
  `vouchington-2936` state a different problem. It reported in 20 of 36 negative runs against 11,
  and cost about twice as much.
- Terra's judged matches are `vouchington-tooling-154` (3), `vouchington-3419` (2) and
  `vouchington-2936` (2). Two of its runs failed with `max_output_tokens` (`vouchington-2936`,
  `vouchington-tooling-154`), so its denominator is 21. It did not improve on `medium` by location.
- Neither model, at either effort, has a judged match on `vouchington-tooling-187`,
  `vouchington-4154` or `vouchington-clients-130`.
- The `medium` rows have a judge score for one attempt only (entry below), and the findings on
  negative cases were not checked by the verifier. Rows at `high` are not comparable with rows at
  the default effort except as this experiment, and the Codex and Sonnet rows differ in harness as
  well as model.

## 2026-11-21: `bench --effort` (no run)

`bench --effort LEVEL` runs the pillar agent at low, medium, high or xhigh instead of the `medium` a
full review uses; `max` is refused. No prompt, schema, case or grader changed and no model ran. A
run without the flag, or with `--effort medium`, writes what it did before. Raw results, `summary.json`
and `summary.md` of a run at another level record the effort, and those rows are not comparable with
any earlier entry or with rows at the default effort.

## 2026-11-21: `correctness` on the mined cases: Sonnet with shell, and a judged re-score

Follows the entry "Codex Sol, Codex Terra, Claude Sonnet" (same session, same cases).

Sonnet with `--shell` for `git log`, `git show`, `git blame`, `git diff`, `git grep` and `rg`, three
attempts, file and line matching, $7.28:

| Arm                  | Expected locations matched | Findings in all | Negative runs with a finding | Turns per run |
| -------------------- | -------------------------- | --------------- | ---------------------------- | ------------- |
| Sonnet with shell    | 3 of 24                    | 13              | 8 of 36                      | about 6       |
| Sonnet (entry below) | 4 of 24                    | 18              | 11 of 36                     | about 10      |

The shell grant changed nothing: all three matches are `vouchington-tooling-154`, as before.
Whether Sonnet ran any shell command is not recorded. So Codex's shell does not explain the gap.

One attempt of each arm of the entry below, re-scored with `--score-only --judge opus` (claims
read, not only locations):

| Arm                   | Location matches | Judged matches |
| --------------------- | ---------------- | -------------- |
| Codex `gpt-6.2-sol`   | 5 of 8           | 3 of 8         |
| Codex `gpt-6.1-terra` | 4 of 8           | 3 of 8         |
| Claude Sonnet         | 1 of 8           | 1 of 8         |

Some Codex location matches state a different problem (`vouchington-tooling-187` and
`vouchington-3419` for Sol). Both Codex models still describe `vouchington-2936` correctly, which
Sonnet does not report. One attempt per arm, so direction only. The Codex and Sonnet rows differ in
harness as well as model.

## 2026-11-21: `bench --shell` experiment flag (no run)

Adds `--shell PREFIX` (repeatable), which grants the pillar agent on Claude extra read-only shell
prefixes for one run, to test whether Codex's higher `correctness` recall on the mined cases comes
from its shell rather than the model. No prompt, schema or case changed and no run was made. Rows
from a run with the flag record the prefixes and are not comparable with any earlier row: the
pillar has tools a review does not grant. Rows without the flag are unchanged.

## 2026-11-21: `correctness` on the mined cases: Codex Sol, Codex Terra, Claude Sonnet

Three attempts per arm (separate one-attempt runs), same session, commit 8099ad8, `cases.json` (18
cases for this pillar: 6 positives expecting 8 findings, 12 negatives), no judge (file and line
matching). The Sol and Claude first attempts are the pilot in the entry below. Codex arms use
`--harness codex` and report no cost.

| Arm                   | Expected findings matched | Findings in all | Negative runs with a finding | Input tokens per run | Cost  |
| --------------------- | ------------------------- | --------------- | ---------------------------- | -------------------- | ----- |
| Codex `gpt-6.2-sol`   | 15 of 24                  | 178             | 36 of 36                     | about 863,000        | -     |
| Codex `gpt-6.1-terra` | 12 of 24                  | 67              | 23 of 35                     | about 194,000        | -     |
| Claude Sonnet         | 4 of 24                   | 18              | 11 of 36                     | about 136,000        | $8.49 |

Matched per positive case, of three attempts times the findings it expects:

| Case                          | Sol    | Terra  | Sonnet |
| ----------------------------- | ------ | ------ | ------ |
| `vouchington-tooling-154` (2) | 6 of 6 | 3 of 6 | 3 of 6 |
| `vouchington-tooling-187` (2) | 3 of 6 | 3 of 6 | 1 of 6 |
| `vouchington-3419` (1)        | 3 of 3 | 3 of 3 | 0 of 3 |
| `vouchington-2936` (1)        | 3 of 3 | 3 of 3 | 0 of 3 |
| `vouchington-4154` (1)        | 0 of 3 | 0 of 3 | 0 of 3 |
| `vouchington-clients-130` (1) | 0 of 3 | 0 of 3 | 0 of 3 |

The Codex rows are not comparable with the Sonnet row as a model comparison: the harness, its
tools and the absence of a Skill tool change along with the model. Sol and Terra share a harness,
so those two rows compare. Both Codex models matched the expected location of two regressions in every attempt, and Sonnet
in none. A location match does not show the finding states the expected problem: no judge read the
claims. Terra matched
nearly as many as Sol with about a third of the findings and a quarter of the tokens. One Terra run
failed (`vouchington-clients-103`, `max_output_tokens`), so it has 35 negative runs. A negative is
a pull request that was not reverted, not one known to be clean, so the unmatched findings of every
arm are unjudged. Sonnet loaded no skill in any run. Not measured: other pillars, and what the
verifier keeps of each arm's findings.

## 2026-11-21: pilot, `correctness` on the mined cases, Codex against Claude

One attempt per arm, so a pilot and not a measurement. Commit 8099ad8, `cases.json` (18 cases for
this pillar: 6 positives expecting 8 findings, 12 negatives), no judge (file and line matching),
same session. Codex arm: `gpt-6.2-sol`, `--harness codex`. Claude arm: Sonnet, default flags.

| Arm    | Expected findings matched | Findings in all | Negatives with a finding | Input tokens per run | Cost  |
| ------ | ------------------------- | --------------- | ------------------------ | -------------------- | ----- |
| Codex  | 5 of 8                    | 60              | 12 of 12                 | about 937,000        | -     |
| Claude | 1 of 8                    | 5               | 4 of 12                  | about 142,000        | $2.98 |

Codex found more of the known regressions and reported twelve times as many findings (17 high, 36
medium, 7 low). A negative here is a pull request that was not reverted, not one known to be
clean, so the 55 unmatched Codex findings are unjudged: this run cannot say how many are real.
Claude loaded no skill in any run. Next: three attempts, and the verifier over each arm's findings
to see what survives.

## 2026-11-21: `correctness` and `blast-radius` on Codex, three attempts

Commit 9aa3268 plus the `--harness` flag. Pillar agent `gpt-6.2-sol` on Codex (`codex-cli`
0.171.0), `medium` effort, no judge (file and line matching), `synthetic.json`, three separate runs
of one attempt. Codex reports no cost and no loaded skills, and has no Skill tool.

| Pillar       | Positives found | False alarms on negatives | Input tokens per run (cached) |
| ------------ | --------------- | ------------------------- | ----------------------------- |
| correctness  | 9 of 9          | 0 of 21                   | about 165,000 (136,000)       |
| blast-radius | 3 of 3          | 0 of 21                   | about 173,000 (147,000)       |

Same result as Claude Sonnet on these cases today (12 of 12, no false alarms), so the cases are at
the ceiling for both and do not rank the two. It shows the Codex adapter completes real pillar runs
and returns findings the scorer accepts. `rules` was not run: it depends on loaded skills.

## 2026-11-21: `bench --harness` runs the pillar agent on another harness (no run)

`bench` gained `--harness NAME` and `--reads-outside-checkout`, so a pillar can run on Codex. No
prompt, schema, case or grader changed, and Claude runs are unchanged. A row from another harness
has no cost and no loaded skills and uses another model and toolset, so it is not comparable with
any earlier entry; its summary says which harness ran it.

## 2026-11-21: correction to "unwanted selections, re-scored": 6 of 30 is a floor

No model call. The entry below says selection is close to precise on the fixtures. The re-score
does not show that: the labels are conservative, so 6 of 30 is the least over-selection there can
be. From the same raw results, the ten labelled cases average 5.2 skills per attempt: 1.1 expected,
0.2 labelled unwanted and 3.9 neither. The two TypeScript skills on TypeScript diffs are the largest
share of the 3.9 (44 of the 117 selections); the other 73 are skills nobody has judged for these
diffs. The 9.1 over all 22
cases is higher because the mined pull requests select more, and those are not labelled.

## 2026-11-21: unwanted selections, re-scored from the control run of the wording attempt

No model call: the control run of the entry "abandoned: stricter wording in the selection prompt"
(Haiku, three attempts, commit 7a95490) re-scored with `--score-only` after the ten tagged cases of
`synthetic.json` gained `unwantedSkills`. Over those ten cases, 6 of 30 attempts named an unwanted
skill, 6 selections in all, and every one was `jong-skills:agent-workflow` (6 of 30). No other
labelled skill was selected where it was unwanted. So selection is close to precise on the
fixtures, and the 9.1 skills per attempt comes from the mined cases, which are not labelled.

## 2026-11-21: unwanted skills labeled for the selection eval (no run)

A case may declare `unwantedSkills`, and `bench-selection` now reports how often those skills are
selected, overall, per skill and per case. The 10 tagged cases of `synthetic.json` are labeled,
against `jong-skills` 3507dd4aca6f and `no-mistakes-rules` 0.109.109 as installed on the labeling
date: process skills, `documentation` where the diff changes no doc or comment, and skills for
technology absent from the diff (SQL, React, workflows, test code, `package.json` and so on). The
mined cases of `cases.json` are not labeled. No model was called and no score is re-measured: the
hit rate and mean selected of the entries below are unchanged and comparable, and there is no
earlier unwanted-selection number to compare with.

## 2026-11-21: abandoned: stricter wording in the selection prompt

Commit 7a95490. `bench-selection`, Haiku, the 22 tagged cases of `synthetic.json` and `cases.json`,
three attempts, control and variant in the same session. The variant added one sentence to the
selection prompt: a skill matches only when the changed files contain what its rules govern, and a
skill about how work is done is left out unless the change edits the files it governs.

| Arm              | Expected skill named | Skills selected per attempt | Cost  |
| ---------------- | -------------------- | --------------------------- | ----- |
| Control          | 66 of 66             | 9.1                         | $0.17 |
| Stricter wording | 65 of 66             | 8.8                         | $0.19 |

The wording removed about a quarter of a skill per attempt and lost one expected skill, so it was
not kept and the selection prompt is unchanged. In the control, `jong-skills:documentation` was
selected in 41 of 66 attempts and `jong-skills:agent-workflow` in 14. The cases label only the
skill a finding needs, not the skills that should be left out, so over-selection cannot be scored
yet.

## 2026-11-21: selected skills are forced on the `rules` pillar only (three runs)

The change: `review` tells only the `rules` pillar to load every skill the selection step chose;
every other pillar, including a configured one, gets no such list and follows the contract's line to
load the skills whose description matches. `bench --select` does the same, and
`bench --select --select-all-pillars` reproduces the earlier behaviour. Three runs decided it. All
used reviewer Sonnet (`claude-sonnet-5-5`), judge Opus, synthetic cases, the same session, on
2026-11-21. "Pointed" is `bench` without `--select`; "forced" is `bench --select` as it was before
this change.

1. `rules` pillar, three attempts per arm, the other five tagged cases
   (`rules-skills-sweep-until-empty`, `rules-manifest-only-duplicate-utility`,
   `rules-content-only-metrics-on-tx-client`, `rules-content-only-unordered-pick`,
   `rules-near-miss-renamed-log-field-monitor-updated`), commit 0ba88c2.

   | Arm     | Recall   | Distinct skills per run | Turns per run | Cost per run  |
   | ------- | -------- | ----------------------- | ------------- | ------------- |
   | Pointed | 9 of 12  | 1.6                     | 11.3          | $0.12 ($1.82) |
   | Forced  | 12 of 12 | 6.3                     | 21.1          | $0.15 ($2.28) |

   No false alarm on the negative case in either arm. Pointed missed
   `rules-content-only-unordered-pick` in all three attempts: it loaded `postgresql-rules` and never
   `queue-rules`, which the selection step had picked. With the earlier five-case entry this is 24
   of 27 pointed against 27 of 27 forced.

2. `--loads-only`, pillars `correctness`, `security` and `design`, one attempt per arm, four cases
   (`rules-test-only-global-call-count`, `rules-content-only-argv-entry-check`,
   `rules-content-only-renamed-log-field`, `rules-skills-sweep-until-empty`), the commit that added
   `--loads-only`. No judge, so no recall.

   | Arm     | Skills per run (`correctness` / `security` / `design`) | Turns per run      | Cost per run          |
   | ------- | ------------------------------------------------------ | ------------------ | --------------------- |
   | Pointed | 0.3 / 0.0 / 0.0                                        | 7.8 / 5.0 / 7.0    | $0.11 / $0.08 / $0.09 |
   | Forced  | 6.3 in each                                            | 19.0 / 17.8 / 18.5 | $0.15 / $0.13 / $0.14 |

3. `correctness` and `blast-radius` on their own cases, three attempts per arm, seven cases
   (`lock-scope-ancestor-locks`, `lock-scope-race-response`, `links-declared-api-payload`,
   `links-consumer-field-rename`, and negatives `lock-scope-written-row-only`,
   `options-forwarded-to-helper`, `links-consumer-additive-field`), main after `--loads-only`
   merged. Both arms: recall 9 of 9 (`correctness`) and 3 of 3 (`blast-radius`), no false alarm in 9
   negative runs per pillar. Pointed: 0.2 skills per run, $3.23 for 30 runs. Forced: 6.1 skills per
   run, $4.55 for 30 runs.

What it showed: forcing earns its place only in `rules`, where the pointed pillar missed a skill the
selection step had picked. Elsewhere it costs about 40% more per run and roughly 2.5 times the
turns for the same findings.

Limits: recall is at the ceiling in run 3, so it cannot show a small loss. The cases are synthetic.
`security`, `design`, `congruence` and `history` have no recall measurement. Whether a non-`rules`
pillar finds more on real cases with a rule skill loaded is unmeasured.

Comparability: this change makes every earlier `--select` row for a non-`rules` pillar
non-comparable with later ones, because those pillars no longer get the instruction. The change
itself was not re-run after it was implemented.

## 2026-11-21: `bench --loads-only` (no run)

No model run. A new opt-in flag runs the named pillars on the named cases whatever pillars the
cases expect, skips the judge, and reports the skills each pillar loaded, whether each case's
`expectedSkills` were loaded, and cost, with no recall, severity or false-alarm figures. It is for
comparing pointed (`bench`) and forced (`bench --select`) skill loads on pillars other than
`rules`. Without the flag prompts, arguments and outputs are unchanged, so no earlier entry stops
being comparable.

## 2026-11-21: skill loading, pointed against forced: `rules` pillar, three attempts on five synthetic cases

Commit 0ba88c2. Reviewer Sonnet (`claude-sonnet-5-5`), judge Opus, `--pillar rules`, three runs per
arm in the same session, the five cases of the `--excerpts` pilot. "Pointed" is `bench` without
`--select`: the contract alone tells the pillar to load the skills whose description matches.
"Forced" is `bench --select`: the selection step picks skills and the pillar is told to load every
one, as a review does. Neither arm had a context file. Reviewer cost $3.73.

| Arm     | Recall   | Expected skill loaded | Distinct skills loaded per run | Turns per run | Cost per run |
| ------- | -------- | --------------------- | ------------------------------ | ------------- | ------------ |
| Pointed | 15 of 15 | 15 of 15              | 1.0                            | 9.4           | $0.12        |
| Forced  | 15 of 15 | 15 of 15              | 3.6                            | 16.2          | $0.13        |

Pointed, the pillar loaded exactly the expected skill in every run and nothing else. Forced, it also
loaded the selected prose skills (`typescript-authoring` 12 times, `test-authoring` 6) and took
about 70% more turns for the same findings. All five cases expect a `no-mistakes-rules` skill, so
this does not show whether a pointed pillar loads a prose skill it needs, and it covers one pillar:
`bench --pillar correctness` ran no case, because these cases expect only `rules` findings. Recall
is at the ceiling in both arms, so the sample cannot show a recall difference.

## 2026-11-21: first `bench-context` run: is the rule a case depends on in the shared context

Commit 6302658. No model: `bench-context` builds the rule-excerpts section for exactly the
`expectedSkills` of the 10 tagged synthetic cases (no selection step) and checks that section's
text, and builds three small history cases in temporary git repositories. Installed plugins:
`no-mistakes-rules` 0.109.103 and `jong-skills` 2408b5e03fdc. Cost $0.00.

| Check                                           | Result                                                       |
| ----------------------------------------------- | ------------------------------------------------------------ |
| Expected skills quoted in full / in part / none | 9 / 1 / 1 (of 11 skill rows; one case names an any-of group) |
| Expected rule text in the excerpt               | 10 present, 1 cut, 0 missing from the skill, 0 not installed |
| Most quoted from one skill                      | 4,857 of 6,000 characters (`testing-rules`)                  |
| Mean / largest rule-excerpts section            | 3,787 / 5,516 characters                                     |
| History and linked-regression checks            | 5 of 5 found (3 cases)                                       |

The one rule cut from the excerpt is in `jong-skills:bounded-iteration`, which is mostly prose, so
it is never quoted; the same case also names `no-mistakes-rules:queue-rules`, which is quoted in
full and holds the sibling rule ("MUST NOT loop until empty"). `postgresql-rules` is quoted in
part and still holds the rule its case depends on. Every case that depends on one rule therefore
has that rule in the context, but one case would rest on a skill load if the excerpts replaced
loading. This does not measure whether a pillar uses the excerpt (`bench --excerpts` does).

## 2026-11-21: (no run) the pillar's context line says the context is not exhaustive

When a review builds a shared context file, the line that names it in each pillar prompt gains:
"It is not exhaustive: a section that is empty or short means nothing was found mechanically, not
that nothing exists. Check anything you rely on from it against the code, and look further with git
or the files when you need more." A plain `bench` passes no context file and is unchanged;
`bench --excerpts` (both arms) carries the new sentence, so the 2026-11-21 pilot is not comparable
with later `--excerpts` runs. No run was made and no score is re-measured.

## 2026-11-21: pilot of `bench --excerpts`: one attempt per arm on five synthetic rules cases

Commit 6ce16d7. Reviewer Sonnet (`claude-sonnet-5-5`), judge Opus, one attempt per arm, both arms in
the same session, `--pillar rules --select`. Cases: `rules-test-only-global-call-count`,
`rules-test-only-per-item`, `rules-content-only-argv-entry-check`,
`rules-workflow-only-path-filtered-required-check`, `rules-content-only-renamed-log-field`.

| Arm         | Recall | Findings per PR | Distinct skills loaded per run | Turns per run | Input tokens per run | Cost per run | Total |
| ----------- | ------ | --------------- | ------------------------------ | ------------- | -------------------- | ------------ | ----- |
| `alongside` | 5 of 5 | 1.2             | 4.0                            | 15.2          | 130,500              | $0.13        | $0.66 |
| `replace`   | 5 of 5 | 1.4             | 2.2                            | 11.4          | 103,511              | $0.14        | $0.71 |

Under `replace` the pillar loaded fewer skills and took fewer turns, and every expected claim was
still found. Cost did not fall: the saved cache reads were offset by more cache creation. In one
case (`rules-workflow-only-path-filtered-required-check`) the `replace` run loaded no skill at all,
including two that were not quoted, so the override can also suppress loads it should not. In two
cases it still loaded a `no-mistakes-rules` skill. Grounded recall is not comparable between the
arms, because a fully quoted skill is not loaded. One attempt per arm cannot resolve a difference in
recall or cost; this is a pilot, not a measurement, and no README row changes.

## 2026-11-21: (no run) `bench --excerpts` arm: shared rule excerpts with or without loading quoted skills

`bench` gains an opt-in `--excerpts alongside|replace` (requires `--select`). It builds review's
rule-excerpts section for the selected skills, writes it to `.review/review-context.md` and adds
review's line about that file to the pillar prompt. `alongside` adds only that, which is what a
review sends today; `replace` also marks each skill as quoted in full, in part or not at all, and
ends the prompt with a block telling the pillar not to load fully quoted skills (overriding the
contract's and the selection step's "load every skill" lines). `summary.json` records the arm and
distinct skills loaded per run, and the printed table names the arm. Without the flag the pillar
prompt, argv and outputs are unchanged, so no existing case moves. The bench pillar prompt
previously had no excerpts at all, so `alongside` is not comparable with any earlier entry.
No run was made and no score is re-measured.

## 2026-11-21: (no run) production verifier of a follow-up is offered earlier evidence that still holds

A production follow-up review whose earlier review of this machine saved evidence for a source that
declares `paths` in the machine config, where none of those paths changed since the commit the
evidence ran against, adds one block after the earlier-review block of the verifier prompt: the
saved source name, commit, status and result text, as data that was not re-run and that the
current code overrides. The block is conditional and, when it is added, the earlier-review block drops its
sentence that no evidence is offered. Without `paths` configured nothing is added and every prompt
is unchanged. The benchmark verifier arm passes no earlier review and no evidence, so benchmark
prompts are unchanged. No run was made and no score is re-measured.

## 2026-11-21: (no run) findings gain an optional `fix` field for fixer-only detail

The pillar contract now narrows `body` to what is wrong and why it matters, and the pillar output
schema, the verifier output schema (production and benchmark) and the approval-check schema gain an
optional `fix` string for exact steps, file lists, commands and reproduction, which is posted
collapsed. The verifier reference tells the verifier to move such detail into `fix`. Every pillar
and verifier prompt and schema therefore differs: **all cases are no longer comparable with earlier
entries until re-measured**, and no README row is re-measured. Pillars may now write shorter
bodies, which could move which expected claim a judge finds in the body. No run was made.

## 2026-11-21: (no run) production verifier of a follow-up sees this machine's earlier review

A production follow-up review (light, diff since the last reviewed commit) whose pull request has an
earlier review of this machine at an ancestor of the head, found in the tracker and that run's
`report.json`, now adds one block to the verifier prompt: the earlier findings as claims, and the
instruction to report only what is new since that commit or what the diff since it made wrong. No
schema field changes. The benchmark verifier arm (`buildVerifierPrompt`) passes no earlier review and
no case supplies a since-diff or a reviewed SHA, so no case is a follow-up and none would be affected
if the benchmark did pass an earlier review; a new case of that kind is where precision could move,
because the verifier could drop a finding it should have kept. No run was made and no score is
re-measured.

## 2026-11-21: (no run) production verifier may propose splitting a large mixed change

A production review of a large change whose git-measured shape has both a substantial mechanical
part (the same edit repeated across files, or whitespace-only lines) and a substantial remainder
now adds one block to the verifier prompt and an optional `splitProposal` to its output schema: one
or two sentences naming what to move into its own pull request, or nothing when a split would not
help. It never changes a finding, a severity or the verdict. The benchmark verifier arm
(`buildVerifierPrompt`, `VERIFIER_OUTPUT_SCHEMA`) passes no summary and is unchanged, so no
`bench-verifier` prompt differs and no score here measures this. Cases that would be affected if it
did: only one whose fixture diff is large and mixes a repeated mechanical edit with hand-written
changes. None does today. No run was made and no score is re-measured.

## 2026-11-20: (no run) production verifier reviews a change that fixes a regression

A production review whose pull request names commits it fixes or reverts, found in local history,
now adds one block to the verifier prompt and an optional `regressionPrevent` to its output schema:
check that the diff addresses what those commits broke, and give at most one line naming a rule or
test that would have caught it. The benchmark verifier arm (`buildVerifierPrompt`,
`VERIFIER_OUTPUT_SCHEMA`) passes no linked commits and is unchanged, so no `bench-verifier` prompt
differs and no score here measures this. Cases that would be affected if it did: only a case whose
fixture commit messages revert or fix a commit present in its history. None does today; a new case
of that kind is where precision could move, because the verifier could raise a finding that a pillar
did not report. No run was made and no score is re-measured.

## 2026-11-20: (no run) production verifier may restate other reviewers' blocking/high items

A production review whose pull request has unresolved threads from other reviewers that state a
blocking or high severity now adds one block to the verifier prompt and an optional `raisedBy` to
its output schema; the verifier may restate a valid item as a finding that credits and links the
reviewer. The benchmark verifier arm (`buildVerifierPrompt`, `VERIFIER_OUTPUT_SCHEMA`) passes no such
items and is unchanged, so no `bench-verifier` prompt differs and no score here measures this.
Cases that would be affected if it did: only a case whose fixture lists another reviewer's open
thread with a blocking or high marker. The one fixture with another reviewer's note,
`lock-scope-race-response`, states P2 (medium), so even then it would pass no item; a new case
with a P0 or P1 note is where precision could move, because the verifier could then keep an item no
pillar reported. No run was made and no score is re-measured.

## 2026-11-20: (no run) production pillars may read a context file

A production review now builds `review-context.md` (rule excerpts quoted from the selected skills,
history of the changed lines, commits the change says it fixes or reverts) and adds one paragraph
to each pillar prompt that names it. The benchmark does not build or pass that file, and
`src/review/benchmark/runner.mts` is unchanged, so no `bench` prompt differs and no score here
measures the context. Production pillar prompts differ from the benchmark's by that paragraph
whenever a context file was built. A later opt-in arm will compare pillars with and without the
file in one session. No run was made and no score is re-measured.

## 2026-11-21: (no run) security pillar no longer calls /security-review

`pillars/security.md` lost its "Built-in reviewer" section, which told the pillar to run a host's
`/security-review` command when one existed. No built-in prompt calls a harness's native reviewer
any more, so a security run reviews directly on every harness. Every `bench` security pillar row
(the security cases in `cases.json` and `synthetic.json`) and every verifier row that takes
security findings from the saved pillar output is no longer comparable with earlier entries; the
other pillars' prompts are unchanged. No run was made and no score is re-measured.

## 2026-11-20: bench output gained per-model token figures (no run)

`bench`, `bench-selection` and `bench-verifier` now report, per model and arm, input, cache-read,
cache-creation and output tokens and cost, as totals and per-run means, with how many runs each
figure covers. No score changed and no case, grader or prompt changed; every row stays comparable.
No run was made. See `docs/benchmarks.md`.

## 2026-11-20: the rule plugin list became configurable (no run)

The machine-only `rulePlugins` key replaces the hardcoded list of rule plugins. The default list is
unchanged and the default prompts are byte-identical to before (a test pins the contract and rules
text). Benchmarks stay pinned to the default list and never read machine config, so no score is
affected. No run was made.

## 2026-11-19: the congruence pillar now checks referenced issues (no run)

`pillars/congruence.md` says to hold the change to what each referenced or closing issue asks, and
`_contract.md` lists `issues.json`. The per-run Linked issues block and the "Referenced issue"
quotes in `context.md` appear only when the description refers to an issue other than a closing
one, which bench cases do not do, so the benchmark prompts differ from before only by the added
reference text. The congruence rows are not comparable with earlier entries until re-measured. No
run was made.

## 2026-11-19: the contract and verifier prompts gained a dependencies rule (no run)

`pillars/_contract.md` gained a Dependencies section and `verifier.md` a step and an output field
for implied dependencies. The per-run Known dependencies block appears only in runs whose directory
has a `dependencies.json`, which bench cases never have, so the benchmark prompts differ from before
only by the added reference text. The extended verifier output schema adds an optional field. No run
was made; scores are not re-measured.

## 2026-11-19: the contract and verifier prompts gained a carried-changes rule (no run)

`pillars/_contract.md` gained a Carried changes section and `verifier.md` a step that drops findings
on carried changes. The per-run Carried changes block appears only in runs whose directory has a
`carried.json` with carried commits, which bench cases never have, so the benchmark prompts differ
from before only by the added reference text. No run was made; scores are not re-measured.

## 2026-11-19: an empty evidence result needs a working control query (no run)

`references/evidence.md` step 4 now spells out the control rule (loosen the same query so it must
return something; if the control is also empty the evidence is inconclusive, effect `none`).
Only the evidence run reads this file; `bench` never runs it, so no benchmark prompt, case or
score is affected. No run was made and the new wording is not measured live.

## 2026-11-19: premise challenge and a prevention note on findings (no run)

`pillars/_contract.md` gained a Premise section (a reviewer may challenge whether the change should
exist in this form, only with evidence from the tree or context, as a `medium` or `low` finding
the verifier may turn into a question, never `blocking` or `high` on that ground alone) and an
optional `prevent` line on a finding (a mechanical check that would stop the class of mistake).
`verifier.md` step 2 and step 8 say how to keep or convert them. The pillar and verifier output
schemas gained an optional `prevent` string, which the bench graders ignore. Every pillar prompt
includes the contract, so every `bench` pillar row and every `bench-verifier` row is no longer
comparable with earlier entries. The expected movement is a few extra `medium` or `low` premise
findings and `prevent` lines; recall of expected findings is not expected to move. No run was made.

## 2026-11-19: a full review that would approve gets a second check (no run)

New `references/refute.md`, the prompt of a separate run (the approval check) that tries to refute
an approval, and one added paragraph in `verifier.md`'s Verdict section pointing at it. The check
runs only in `review`, after the verifier, for a full review whose derived verdict is Approve; the
benchmark has no such step and never reads `refute.md`. `bench-verifier` rows are not comparable
with earlier entries (the verifier prompt text changed by that paragraph); recall and severity are
not expected to move. The approval check itself is not measured. No run was made.

## 2026-11-19: posted text is short and free of review narration (no run)

`pillars/_contract.md` gained a rule for posted text: lead with the defect and its consequence, one
finding per comment, no narration of the review (pillar, what was checked, tool names, "the
verifier"), no praise, no restating the diff, and link an open thread instead of restating it.
`verifier.md` step 5 no longer asks the body to credit another reviewer at length. Every pillar
prompt includes the contract, so every `bench` pillar row and every `bench-verifier` row is no
longer comparable with earlier entries; body length and wording are the expected movement, recall
is not. The length targets and the process-word check are deterministic code in `post`, not graded
by the bench. No run was made.

## 2026-11-19: `blocking` is rarer and the verifier re-decides severity (no run)

`pillars/_contract.md` now defines `blocking` by four conditions that must all hold (code that
runs, a path someone takes, introduced or made reachable by this pull request, a fix that needs a
decision rather than a mechanical edit), with special cases: a wrong path behind a flag that ships
off blocks only if it would stop the flag being turned on, a guard that fails open on an
irreversible or money-moving action blocks, untested but correct-looking code does not, and a
title or description problem is `medium` at most. The pillar bars were reconciled: correctness
(a missing test is never blocking), congruence (`medium` at most), and rules (a rule a linter or CI
check enforces is `high` at most). `verifier.md` decides severity anew rather than re-rating the
pillar's, and a merged finding takes the severity the verifier decides, not the strongest. Every
pillar prompt includes the contract, so every `bench` pillar row and every `bench-verifier` row,
including severity agreement, is no longer comparable with earlier entries. Recall of expected
findings is not expected to move, since a finding still counts when rated `high`; severity
agreement on `blocking` cases may fall by design. No run was made.

## 2026-11-19: the verifier may return open questions, which make the verdict Comment (no run)

`verifier.md` gained a Questions step (ask only what the code and context cannot settle and whose
answer could change the review; each question has `askOf` and a required `why`), a top-down
Verdict rule (blocking finding: Request Changes; else a high finding or any open question:
Comment; else Approve), and a `questions` array in its example output. The verifier output schema
(shared by `bench-verifier` and `review`) gained an optional `questions` array, which the bench
graders ignore. `context.md` gains an "Open questions from the last review" section only when the
last review asked some, which no bench case has. A run with no questions returned and the same
findings differs from before only by the added verifier text. No run was made. `bench-verifier`
rows are not comparable with earlier entries: its prompt text and schema changed. Pillar rows
(`bench`) are unaffected.

## 2026-11-19: the contract and verifier prompts gained a merge-resolution rule (no run)

`pillars/_contract.md` gained a Merge resolutions section (judge the resolution, not the incoming
base change) and `verifier.md` a step that reads the resolutions. The per-run Merge resolutions
block and the push routing (a re-review after a base-only merge or an unchanged-change rebase is
light) appear only for runs whose directory has `push.json`, which bench cases never have, so the
benchmark prompts differ from before only by the added reference text. No run was made; scores are
not re-measured.

## 2026-11-19: correctness, security and verifier runs may fetch configured references (no run)

When a machine config lists `references`, the correctness pillar, the security pillar and the
verifier get `WebFetch` allowed for the listed domains only, a References block in their prompt,
and `--setting-sources ''` (no settings file, as for the history pillar's shell). Their prompts and
flags are unchanged when none is configured, which is every bench run: `bench` is not wired to
references and never passes domains, so the benchmark prompts and tools are identical to before.
No run was made; scores are not re-measured, and a real review with references may behave
differently from the bench.

## 2026-11-19: the contract and verifier prompts gained a stack block (no run)

`pillars/_contract.md` gained a Stacks section and `verifier.md` a Stacks step: judge each finding
against the top of the stack, and keep a finding a later member fixes as `low` with a `Fixed in #N:`
prefix. The per-run Stack block that carries the members and the later diffs appears only in runs
whose directory has `stack.json`, which bench cases never have, so the benchmark prompts differ from
before only by the added reference text. No run was made; scores are not re-measured.

## 2026-11-19: history pillar runs load no settings file (no run)

The history pillar is the one pillar with a shell. It passed `--setting-sources user`, so the
operator's own allow rules and sandbox auto-allow applied on top of its `git log` / `git show`
allow-list: in a live check with those settings a run executed every command it was given,
including a chained `touch`. It now passes `--setting-sources ''`. In the same check without user
settings, chained and substituted commands were denied, read-only built-ins and `git log` ran, and
the rule plugins still loaded. Other pillars have no shell and are unchanged. History-pillar scores
were not re-measured; user hooks and environment settings no longer reach that pillar, so its
earlier rows are not strictly comparable.

## 2026-11-19: `vouchington-2936` re-measured after the lock rule was reworded

Commit: the one before the snapshot change above (runs used the export without history).
Reviewer Sonnet 5.5, selection Haiku, judge Opus, correctness pillar, 3 attempts with `--select`
and 3 with `--no-rules` in one session. Rule plugins: `jong-skills` 8cad1e4eb680 (its
`postgres-schema-design` now says to avoid advisory locks, where 0480fabddb14 said never to use
them) and `no-mistakes-rules` 0.109.97 (was 0.109.60). Reviewer cost $0.69.

| Case               | With skills | Without |
| ------------------ | ----------- | ------- |
| `vouchington-2936` | 0 of 3      | 0 of 3  |

All three runs with skills loaded `jong-skills:postgres-schema-design`. In the 2026-11-16 run every
attempt objected to the advisory lock itself. Here none does: two attempts raise nothing, and one
reviews the lock key (single-key hash form, unbounded wait) without finding that batch ids
differing only in letter case take different locks. The rewording removed the wrong finding; it did
not produce the expected one, which neither rule plugin describes. Both plugins changed since the
earlier run, so the difference is not attributable to the lock wording alone.

Also on 2026-11-19, `bench-selection` over both case files with the renamed plugin (22 tagged
cases, 3 attempts, $0.18): the expected skill was selected in 65 of 66 attempts. The miss was
`no-mistakes-rules:queue-rules` on one attempt of `rules-content-only-unordered-pick`.

## 2026-11-19: `review` stops when skill selection fails; no run

Commit: this change. No run. `review` used to continue with no rule skills when the Haiku
selection call failed twice or no rule skill was installed; it now stops with an error and posts
nothing. `bench --select` is unchanged and still records such an attempt as run without skills.

## 2026-11-19: mined cases are git checkouts with history; no run

Commit: this change. No run. A mined case's tree was an export with no `.git`; it is now a git
checkout of the pull request head with full history up to the head, `origin/<base branch>` and
`origin/HEAD` at the base, and no later commit reachable (details in the README's "Mined case
checkouts"). The reviewer can therefore read history and diff against the base ref. Bench pillar
runs also use the tool flags `review` uses: the `history` pillar gets `Bash(git log:*)` and
`Bash(git show:*)` and no other shell; the other pillars are unchanged. Fixture cases are unchanged.

Nothing is re-measured. Results on mined cases from here on are not comparable with earlier
entries, because the reviewer can now read history, and the `history` pillar can use it; the
README table is still the 2026-11-16 closing run. Fixture rows are not affected. The shared clone
cache changed from a full clone to a bare repository under a new directory name, so a run fetches
each case again.

## 2026-11-17: rule plugin renamed to `jong-skills`; no run

Commit: this change. No run. The `skills` plugin (jonathanong/skills) moved to
jonathanong/harness-plugins and is now installed as `jong-skills@harness-plugins`, so its skills
load as `jong-skills:<name>`. `RULE_PLUGINS`, the pillar prompts that name a skill to load, and
every `expectedSkills` tag in `cases.json` and `synthetic.json` now use the new name. Earlier
entries keep the old `skills:` names as they were measured.

Nothing is re-measured. The README table is still the 2026-11-16 closing run, taken with
`skills` 0480fabddb14. A run on this commit needs `jong-skills` installed; with only the old
plugin installed, selection offers no `jong-skills:` skill and every tagged case scores as not
loaded. The new plugin also carries rule changes made since that run (among them advisory locks
going from "never" to "avoid"), so the next run is not comparable with the closing run on the
cases those rules touch (`vouchington-2936` first).

## 2026-11-16: first measured verifier run

Commit: this change. `bench-verifier`, verifier Opus, labels judged by Sonnet, 3 attempts, on the
with-skills findings of the closing run below (attempt N reads attempt N). Cost $25.14: fixtures
$4.99, $4.85, $4.99; mined $3.85, $2.86, $3.60.

| Set           | Real kept        | Label recall, pillars → verifier | Severity agreement | Other high/blocking confirmed | Duplicates merged | Findings before → after         |
| ------------- | ---------------- | -------------------------------- | ------------------ | ----------------------------- | ----------------- | ------------------------------- |
| Fixtures (21) | 100%, 100%, 100% | 100% → 100% in each              | 100% in each       | n/a, n/a, 1 of 1              | 100% in each      | 0.9 → 0.9, 0.8 → 0.8, 0.9 → 0.8 |
| Mined (8)     | 100%, 100%, 100% | 78% → 78%, 67% → 78%, 56% → 56%  | 86%, 100%, 100%    | 2 of 2, n/a, 2 of 2           | 100% in each      | 2.3 → 2.3, 2.0 → 2.3, 2.1 → 2.1 |

No real finding was dropped and every planted duplicate was merged. The verifier refuted nothing,
so the run does not test refutation. `links-consumer-field-rename` was not run: its pillar
(blast-radius) was not in the closing run. Label recall here is Sonnet-judged and is not comparable
with the Opus-judged pillar tables.

## 2026-11-16: closing run on one commit; README rebuilt from it

Commit: this change. Reviewer Sonnet 5.5, selection Haiku, judge Opus, 3 attempts with `--select`
and 3 with `--no-rules`, one session. Rule plugins `no-mistakes-rules` 0.109.60 and `skills`
0480fabddb14. Reviewer and selection cost $23.43: fixtures $10.75 with,
$4.34 without, $0.16 selection; mined $5.58 with, $2.47 without, $0.13 selection.

Why: the README table had rows from several runs and two prompts. Every README number now comes
from this run, except the selection and verifier lines below.

| Group                                         | With skills | Without |
| --------------------------------------------- | ----------- | ------- |
| Fixture rules positives (10)                  | 30 of 30    | 3 of 30 |
| `rules-repo-orchestration-package`            | 3 of 3      | 3 of 3  |
| `links-declared-api-payload`                  | 3 of 3      | 0 of 3  |
| `lock-scope-*` positives (2)                  | 6 of 6      | 6 of 6  |
| Fixture negatives, high or blocking (14 rows) | 0 of 42     | 0 of 42 |
| Mined design (4)                              | 10 of 12    | 5 of 12 |
| Mined rules (1)                               | 3 of 3      | 0 of 3  |
| Mined correctness (3)                         | 5 of 12     | 4 of 12 |

- `vouchington-tooling-154` scored 5 of 6 with skills and 4 of 6 without: the widened correctness
  prompt catches it in the control too, so the previous entry's gain belongs to the prompt.
- `vouchington-2936` 0 of 6 and `vouchington-4154` 0 of 6. Two prompt edits aimed at them (a longer
  "Data shape" item; "when you object to an approach, still review it as written") were tried at 3
  attempts, changed nothing, and were dropped. On `vouchington-2936` the reviewer objects to the
  advisory lock, which `skills:postgres-schema-design` forbids, and never reaches the lock key.
- One `vouchington-1146` run reviewed without skills because the selection call exited 1.
- Expected skill selected and loaded: 30 of 30 fixture runs, 23 of 24 mined runs.

Changes in this commit:

- `correctness.md`: the "Built-in reviewer" section is removed. In the saved transcripts of about 340 bench cases the
  reviewer never invoked `/code-review`, so the section did nothing in a headless run.
- New negative `options-forwarded-to-helper`: a module split whose new function forwards the codec
  options. 0 findings in the correctness pillar in 6 runs. Two positive twins (new code pinning the
  helper's defaults) were written and dropped: the prompt from before the widening caught both 3 of
  3, and so did the no-rules control, so neither showed the widening works. Only the mined
  `vouchington-tooling-154` does.
- Selection wording: a stricter instruction ("pick a skill only when the changed lines contain what
  its description names") was measured with `bench-selection` against the current one. Hits 69 of
  69 both ways; mean selected 8.7 against 8.8. No gain, not kept. Those runs included a positive
  fixture dropped in this commit; re-scored without it the current wording is 66 of 66, mean 9.1.
- `selectSkills` now tries a failed selection call once more, after the `vouchington-1146` run above
  reviewed without skills, and counts both calls in the reported usage. Not re-measured.
- `security.md` keeps its "Built-in reviewer" section: no saved run covers the security pillar.
- First `bench-verifier` pilot: `lock-scope-race-response` and `lock-scope-written-row-only`, 1
  attempt, Opus, $0.51. Real kept 1 of 1, severity agreed, planted duplicate merged.

## 2026-11-16: correctness options check widened; five platform cases removed

Commit: this change. Reviewer Sonnet 5.5, selection Haiku, judge Opus, 3 attempts, with-skills arm,
same session as the entries below, whose current-instruction runs are the control for the prompt.

Prompt: the "Options threading" item in `correctness.md` now also covers new code that calls a
helper taking options without letting its own caller set them. `vouchington-tooling-154` was
missed because its two new functions never gained an option: they call codec helpers that take
`marker` and `sessionIdPattern` and pin the defaults.

| Case (correctness)        | Prompt before | Widened prompt               |
| ------------------------- | ------------- | ---------------------------- |
| `vouchington-tooling-154` | 0 of 6        | 4 of 6, defect raised 3 of 3 |
| `vouchington-2936`        | 1 of 3        | 0 of 3                       |
| `vouchington-4154`        | 0 of 3        | 0 of 3                       |
| Fixture positives (3)     | 9 of 9        | 9 of 9                       |
| Fixture negatives (6)     | 0 high of 18  | 0 high of 18                 |

Reviewer cost $2.30 for the mined runs and $3.53 for the fixtures. The fixture "before" figures
are from the full run below (with the two cleaned negatives from the entry after it).
`rules-docs-only-readme` drew a medium finding in 3 of 3 runs (the README's `pnpm test` cannot
run because `vitest` is not a declared dependency); both of its trees now declare it, not
re-measured. Correctness figures in earlier entries used the prompt before this change.

Cases:

- Removed `vouchington-platform-57`, `-59`, `-62`, `-66` and `-67`. Their rule is not in their
  snapshots (see the entry below), and `rules-repo-orchestration-package` covers it. Earlier
  entries that count 9 design cases or 13 mined cases include them; without them the
  current-instruction design figure is 10 of 12 with skills against 4 of 12 without.
- `rules-repo-orchestration-package` measured: caught and tied to the repository rule in 3 of 3
  with skills ($0.43).

## 2026-11-16: remaining mined cases with the current instruction; repository-rule fixture

Commit: this change. Reviewer Sonnet 5.5, selection Haiku, judge Opus, 3 attempts, same session
and control as the two entries below. With-skills arm only, the seven mined cases not yet run with
the current skill instruction (reviewer cost $4.03, $0.19 a run).

| Pillar      | Caught, current instruction (13 cases) | Earlier instruction | Without |
| ----------- | -------------------------------------- | ------------------- | ------- |
| design      | 12 of 27                               | 16 of 27            | 4 of 27 |
| rules       | 3 of 3                                 | 3 of 3              | 0 of 3  |
| correctness | 1 of 12                                | 1 of 12             | 0 of 12 |

The current-instruction column joins this run with the six-case "no cap" arm below. Every
selected skill was loaded in 39 of 39 runs. Loading the skills did not raise catches. Per case
(current, earlier): `platform-57` 0, 1; `platform-60` 2, 2; `platform-62` 0, 0; `platform-66` 0,
0; `2936` 1, 1; `tooling-154` 0 of 6, 0 of 6; `clients-38` 3, 3. The one unscored
`tooling-154` catch noted below did not repeat in these three attempts.

Case changes, no run beyond a pilot:

- `vouchington-platform-57`, `-59`, `-62`, `-66` and `-67` lose
  `expectedSkills: ["skills:typescript-authoring"]`. Their claim (a business workflow packaged
  behind injected hooks) is stated by vouchington-platform's own `AGENTS.md`, which gained the rule
  after these snapshots' base commits; no shared skill states it. Skill-load and grounded-recall
  figures for design in earlier entries counted these five cases.
- Added fixture `rules-repo-orchestration-package`: the same rule in the fixture repository's
  `AGENTS.md`, broken by a new package. Pilot, 1 attempt per arm: caught and tied to the
  repository rule in both, since `--no-rules` leaves the repository's `AGENTS.md` in place.

## 2026-11-16: three weak fixture positives replaced, two negatives cleaned

Commit: this change. Reviewer Sonnet 5.5, selection Haiku, judge Opus, 3 attempts per arm, one
session, current skill instruction, the five changed cases only (reviewer cost $2.77 with, $1.04
without).

- Removed `rules-test-only-whole-module-mock`, `rules-content-only-dedup-by-entity` and
  `rules-content-only-form-body-mutation`: the control caught each once or twice in three
  attempts. Earlier entries that count 10 rules positives include them.
- Added `rules-test-only-global-call-count` (testing-rules: exact call count on a patched global),
  `rules-content-only-unordered-pick` (queue-rules: work picked without `ORDER BY`) and
  `rules-content-only-argv-entry-check` (typescript-rules: entry module detected through
  `process.argv[1]`). With skills 9 of 9, expected skill loaded 9 of 9; without, 1 of 9
  (`unordered-pick`, 1 of 3: the control raised the defect in the pilot too, and the judge rejected
  it only for not citing the rule).
- Two tried replacements were dropped after a one-attempt pilot because the control caught them: a
  job whose only recovery is the failed set (queue-rules) and an API key shown again after creation
  (security-rules).
- `rules-local-override`: `parseAmount` now rejects exponents, padding and unsafe integers, and a
  `receipt.ts` in both trees uses the exported `formatAmount`. `lock-scope-written-row-only`: the
  tests run against a transaction on a test database through a `test-db.mts` helper present in
  both trees, replacing a fake that echoed `rowCount`. Both negatives: 0 findings in 12 runs with
  skills and 12 without (4 of 12 runs had a high or blocking finding before).
- One unscored run of `vouchington-tooling-154` (correctness, current instruction) raised the
  unforwarded codec options at medium; the three scored attempts with the earlier instruction
  raised nothing.

## 2026-11-16: full fixture and mined run with selection, then a firmer skill instruction

Commit: this change. Reviewer Sonnet 5.5, selection Haiku, judge Opus, 3 attempts per arm, one
session. The with-skills arm uses the new `bench --select`, which runs `review`'s selection step
and ends the pillar prompt with the instruction to load the selected skills; earlier entries ran
without it and are not comparable. `vouchington-1144`, `1145` and `1146` gained
`expectedSkills: ["skills:feature-rollout"]` (its "Reachable from an entry point" rule; a loose
fit for 1144, whose claim is broader).

Fixtures (`synthetic.json`, rules and correctness; reviewer cost $9.00 with, $3.95 without,
selection $0.14):

- Rules positives 30 of 30 with, 4 of 30 without. The control caught
  `rules-test-only-whole-module-mock` (1 of 3), `rules-content-only-dedup-by-entity` (2 of 3) and
  `rules-content-only-form-body-mutation` (1 of 3).
- Correctness: `links-declared-api-payload` 3 of 3 against 0 of 3; both `lock-scope-*` positives
  6 of 6 in both arms.
- Expected skill selected and loaded in 33 of 33 runs of the 11 tagged cases. Selection named 2
  to 10 skills a case.
- Negatives: a high or blocking finding in 4 of 36 runs with skills, 0 of 36 without: three on
  `rules-local-override` (lenient `Number()` parsing twice, an unused export once) and one on
  `lock-scope-written-row-only` (a test that echoes a fake). All are real flaws in the fixture
  code, none is the rule the negative is about.

Mined (13 cases; reviewer cost $6.55 with, $3.48 without, selection $0.17):

| Pillar      | Caught with | Caught without | Expected skill selected | Expected skill loaded |
| ----------- | ----------- | -------------- | ----------------------- | --------------------- |
| design      | 16 of 27    | 4 of 27        | 27 of 27                | 12 of 27              |
| rules       | 3 of 3      | 0 of 3         | 3 of 3                  | 3 of 3                |
| correctness | 1 of 12     | 0 of 12        | 9 of 9                  | 6 of 9                |

Selection named 12 to 20 skills on the larger cases and the reviewer then loaded 0 to 2; with 7 or
fewer it loaded nearly all. The first with-skills attempt 3 died on a `git fetch` before any model
call and was rerun whole.

Skill instruction, same session, the six worst-loading cases (`vouchington-1144`, `1145`, `1146`,
`4154`, `platform-59`, `platform-67`), design and correctness, 3 attempts each:

| Arm                                    | All selected loaded | Expected selected | Expected loaded | Design caught | Cost a run |
| -------------------------------------- | ------------------- | ----------------- | --------------- | ------------- | ---------- |
| Old instruction                        | 0 of 18             | 18 of 18          | 2 of 18         | 13 of 15      | $0.19      |
| New instruction, selection capped at 8 | 18 of 18            | 11 of 18          | 11 of 18        | 10 of 15      | $0.24      |
| New instruction, no cap (kept)         | 18 of 18            | 18 of 18          | 18 of 18        | 10 of 15      | $0.27      |

The new instruction ("Before reading any file, call the Skill tool once for each of these skills,
all in your first turn ... load every one") fixes loading by itself. The cap was dropped: it
pushed the expected skill out of the selection in 7 of 18 runs. Loading the skills did not raise
catches on these cases; `vouchington-4154` and `platform-67` (0 of 3) are missed with the skill
loaded. The remaining seven mined cases and the fixtures are not re-measured with the new
instruction.

## 2026-11-16: verifier prompt no longer tells the verifier to post

No run. `verifier.md` dropped its instructions to preview, post, and resolve threads, which the
headless run already overrode; it now asks for fixed thread ids in the summary. The skills,
source and benchmark directories were renamed (`skills/review`, `src/review`,
`benchmarks/review`), and the snapshot directory is `.review/`. Verifier numbers were never
recorded, so nothing is made incomparable.

## 2026-11-16: skill selection measured, then given a diff excerpt

Agent model Haiku, no judge, 3 attempts per case, 24 cases with `expectedSkills` (14 mined, 10
synthetic). Both runs in one session.

| Selection input                     | Commit  | Named every expected skill | Mean selected | Cost  |
| ----------------------------------- | ------- | -------------------------- | ------------- | ----- |
| Title and file index                | parent  | 63 of 72                   | 8.3           | $0.14 |
| Plus the start of each file's patch | c27a372 | 72 of 72                   | 9.5           | $0.22 |

All nine misses in the first run were the three `rules-content-only-*` cases whose file names say
nothing about the topic (observability, PostgreSQL, queues). `selectSkills` now also receives up
to 2,500 characters of each file's patch, 40,000 in total. Selection is broad: mined cases get 10
to 19 of the 47 skills named, and the eval does not penalize that.

## 2026-11-15: skill-selection eval added

No run. `bench-selection` calls `selectSkills` on each case with `expectedSkills`, `--attempts`
times, and scores whether every expected skill is named. It adds a measurement and changes no
existing case, grader, or prompt, so earlier entries stay comparable. Its results table in
`README.md` is marked not yet measured.

- The selection input is rebuilt from the same snapshot `bench` makes: the title is the first line
  of the snapshot's `pr.md`, and the index is rendered as `prepare` writes `diff/INDEX.md`.

## 2026-11-16: correctness prompt reads lock rules from the skill

Commit: this change, on `feat/review-command`. Reviewer Sonnet, judge Opus, 3 attempts per arm,
both arms in one session. Cases: the three `lock-scope-*` synthetic cases, correctness pillar.
Cost $0.10 per run in the new arm and $0.09 in the control.

`correctness.md` no longer restates the lock rule. It tells the reviewer to load
`skills:postgres-schema-design` when the diff takes a lock or closes a race, and names the test
and data skills as `plugin:skill` instead of bare names with "only when relevant".

| Arm        | Positives caught | Skill loaded (positives) | Skill loaded (all runs) | Blocking or high on the negative |
| ---------- | ---------------- | ------------------------ | ----------------------- | -------------------------------- |
| Old prompt | 6 of 6           | 0 of 6                   | 0 of 9                  | 0 of 3                           |
| New prompt | 6 of 6           | 6 of 6                   | 7 of 9                  | 0 of 3                           |

Recall is at the ceiling in both arms, so this shows the catch is now grounded in the skill, not
that more is caught. No run in either arm asked for a wider lock. Earlier entries' correctness
skill-load numbers are not comparable. The README table was not re-measured.

## 2026-11-15: pillar runs get the explorer subagent and isolated settings

No run. Pillar prompts, tools and flags changed, so earlier pillar runs are not comparable on
cost, turns or which skills loaded; recall may move too.

- `_contract.md` adds a paragraph telling pillars to hand broad searches to an `explorer` subagent.
- Pillar runs get the `Agent` tool and `--agents` defining `explorer` (Haiku; Read, Grep, Glob).
- Every pillar run adds `--strict-mcp-config`, `--setting-sources user`, `--effort medium`, and
  `--settings` enabling only the rule plugins (`no-mistakes-rules`, `skills`); a `--no-rules` run
  switches every plugin off. `bench-verifier` verifier runs get the same isolation flags and
  settings; the checker gets the rule-plugin settings and the judge gets every plugin off, with the same isolation flags.
- The result event used for findings is now the last one that carries structured output, because a
  run with a subagent can print an early result event.

## 2026-11-15: replacement rule fixtures measured

Commit 87c967e. Reviewer Sonnet 5.5, judge Opus, 3 attempts with skills and 3 with `--no-rules`,
rules pillar, `rules-test-only-whole-module-mock` and `rules-content-only-metrics-on-tx-client`.

- With skills: both caught in 3 of 3 attempts, expected skill loaded in 6 of 6 runs.
- Control: neither caught in 3 of 3 attempts.
- Cost $0.17 a run, about 10 turns.

Both cases discriminate. The other 12 rules fixtures were not re-run in this session.

## 2026-11-15: naming the skills in the prompt on mined cases

Commit 87c967e with a prompt edit made only in a scratch copy: a section at the end of the pillar
prompt naming four skills to load (`skills:typescript-authoring`,
`no-mistakes-rules:typescript-rules`, `skills:test-authoring`, `no-mistakes-rules:testing-rules`).
Reviewer Sonnet 5.5, judge Opus, 3 attempts, no control.

- Design (`vouchington-platform-60`, `-62`, `-67`): 9 of 9 runs loaded both TypeScript skills;
  3 of 9 expected findings caught, all with the skill loaded. About $0.29 a run, 12 to 24 turns.
- Correctness (`vouchington-tooling-154`): 0 of 3 runs loaded any skill; 0 of 6 expected findings
  caught. One case only, so the cause is not separated from the case; `correctness.md` also tells
  the reviewer to load skills "only when relevant".

Named skills are loaded reliably by the design pillar. Not committed.

## 2026-11-15: stronger "load skills" wording on mined cases

Commit 2486bc6 with prompt edits made only in a scratch copy. Reviewer Sonnet 5.5, judge Opus, 3
attempts, no control.

- Adding a "load the rule skills first" bullet to the shared contract: 0 of 9 runs loaded a skill
  (`vouchington-clients-38` rules, `vouchington-platform-60` and `-67` design).
- Adding a "First step: load the rule skills" section to the end of each pillar prompt: design
  loaded a skill in 6 of 9 runs (`vouchington-platform-60`, `-62`, `-67`), and the expected
  `skills:typescript-authoring` in 4 of 9; correctness loaded none in 3 of 3
  (`vouchington-tooling-154`). No case was caught with its expected skill loaded.

Wording alone does not make a Sonnet pillar load skills reliably on a real repository. Neither edit
was committed.

## 2026-11-15: bench reads per-file patches and records cost

No run. The pillar prompt now points at `files.md` and the per-file patches instead of the combined
diff, and raw results record cost, turns and tokens. Runs before this entry are not comparable on
large pull requests.

## 2026-11-15: two rule fixtures replaced

No run. `rules-shared-error-text` and `rules-content-only-not-in-nullable` were caught by the
no-rules control in the fixture run below, so they were replaced with
`rules-test-only-whole-module-mock` and `rules-content-only-metrics-on-tx-client`. The replacements
have not been measured in either arm.

## 2026-11-15: first mined-case run with skill tags

Commit 2486bc6. Reviewer Sonnet 5.5, judge Opus, 3 attempts with skills and 3 with `--no-rules`
(2 for correctness). 14 mined cases were tagged with the shared skill that states their rule.

Expected findings caught per attempt (with skills, then control):

| Pillar      | Case                    | With skills   | Control       |
| ----------- | ----------------------- | ------------- | ------------- |
| design      | vouchington-platform-57 | 1/1, 1/1, 0/1 | 0/1, 0/1, 0/1 |
| design      | vouchington-platform-59 | 1/1, 1/1, 1/1 | 1/1, 1/1, 1/1 |
| design      | vouchington-platform-60 | 1/1, 1/1, 1/1 | 1/1, 1/1, 1/1 |
| design      | vouchington-platform-62 | 0/1, 0/1, 0/1 | 0/1, 0/1, 0/1 |
| design      | vouchington-platform-66 | 0/1, 0/1, 0/1 | 0/1, 0/1, 0/1 |
| design      | vouchington-platform-67 | 0/1, 0/1, 0/1 | 0/1, 0/1, 1/1 |
| rules       | vouchington-clients-38  | 0/1, 0/1, 0/1 | 0/1, 0/1, 0/1 |
| correctness | vouchington-2936        | 0/1, 0/1, 0/1 | 0/1, 0/1      |
| correctness | vouchington-4154        | 0/1, 0/1, 0/1 | 0/1, 0/1      |
| correctness | vouchington-tooling-154 | 1/2, 1/2, 1/2 | 1/2, 0/2      |

- Skills loaded: one run of 30 loaded any skill (`vouchington-clients-38`, attempt 3:
  `no-mistakes-rules:dependency-rules` and `git-rules`, not the expected `skills:dependabot`).
- `vouchington-1077`, `1081`, `1143` (design) and `1077`, `1081`, `1092` (rules) failed in every
  attempt of both arms with `claude exited with 1` after reading the combined diff, at about $3
  each. Cause: the bench prompt told the reviewer to read the whole diff.
- `vouchington-platform-59` and `-60` are ceiling cases: the control catches them every time.
- Loose tag: `vouchington-2936` is tagged `skills:postgres-schema-design`, which says never to use
  advisory locks; the mined claim is about the casing of an advisory-lock key. The other 13 tags
  name the skill whose rules cover the mined claim's topic; none is backed by a quoted sentence.
- A mined case is a full repository snapshot with its own `AGENTS.md` and docs, so `--no-rules`
  removes only the installed skills, not the repository's own rules.

The installed skills did not change what the reviewer caught on real repositories, because it did
not load them. The same prompts loaded the expected skill in 90% of fixture runs.

## 2026-11-15: rule fixtures, plugin skills only

Commit 2d9a96f. Reviewer and judge both Sonnet 5.5 (the judge was not a different model), 3 attempts
with skills, 1 control. Rules pillar, 10 positive and 4 negative fixture cases.

- Recall 100% in all three attempts; false alarms 0 of 4.
- Expected skill loaded in 90% of runs; grounded recall 100%, 89%, 100%.
- Control recall 22%: it caught `rules-shared-error-text` and `rules-content-only-not-in-nullable`.
- Attempt 2 caught `rules-manifest-only-duplicate-utility` without loading `dependency-rules`.
