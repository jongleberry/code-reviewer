# Benchmarks

- [Cases](#cases) · [Running](#running) · [Verifier](#verifier) · [Skill selection](#skill-selection)
- [Shared context](#shared-context) · [Focus step](#focus-step) · [Learnings read](#learnings-read) · [Results record](#results-record)
- [Metrics](#metrics)

- See [`benchmarks/review/`](../benchmarks/review/README.md) for current scores and scope.

## Cases

| Case in the `cases.json` array | Selection                                                                | Expected findings                                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Positive                       | PR reverted or needed a regression fix                                   | One or more `expected` entries with pillar, severity, file, head-side line range (or `null`) and the claim a reviewer should have made before the revert |
| Negative                       | Merged PR stayed unreverted with no fix to the same lines within 30 days | None. Measures false alarms.                                                                                                                             |

- Use a line range only when the defect lives on specific lines.
- Approach-level claims (most design, congruence, and history findings) use `"lines": null`, so any finding on the file counts: a reviewer may rightly raise the same concern far from where a labeler guessed.
- `cases.json` holds cases mined from real pull requests: a run fetches each case's base and head commits with the `gh` login and checks the head out as a git repository with its history (see [Mined case checkouts](#mined-case-checkouts)).

- A mined case may carry `"body"`: the description as it read at `headSha`.
- The reviewer is then given that text.
- Without it the run reads the pull request's current description, which is right for a merged pull request and wrong for an earlier head of one that was revised: a description rewritten after review can state the fix, and the reviewer finds the defect by comparing the two.

### Fixture cases

- A case can instead use `"fixture": "<dir>"` (relative to the cases file) in place of `repo`, `pr`, `baseSha`, and `headSha`; set exactly one shape.
- A fixture is a synthetic, minimal pull request that needs no clone or `gh`:

| Fixture                 | Details                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base/` and `head/`     | the smallest trees that express the pattern. `head/` becomes the reviewer's working tree, and the diff is `git diff --no-index base head` with paths shown as `a/<path>` and `b/<path>`.                                                                                                                                                                                                                                |
| `pr.md`                 | the title on the first line (`# ...`), then the description.                                                                                                                                                                                                                                                                                                                                                            |
| `context.md` (optional) | copied to `.review/context.md`, written like the "Other reviewers and comments" section of the live run. The pillar prompt mentions that file only when present.                                                                                                                                                                                                                                                        |
| `run/` (optional)       | copied into `.review/`: the files `prepare` writes into a run directory, `stack.json` with `stack/<number>/` (an `INDEX.md` and numbered patches; the index lists them under `.review/stack/<number>`), `push.json` with `merges/`, and `carried.json`. `bench` and `bench-verifier` build the Stack, Merge resolutions and Carried changes blocks from them with the live builders, so a case without `run/` has none. |

- `repos/<name>/` (optional) holds repositories with instructions, skills and code.
  The fixture stages repositories its configs list as consumed by the case's `repoId`
  (matched by directory name). A repository
  configured as consuming that `repoId` is staged as a consumer.
- `configs/<owner>/<name>.json` (optional): reviewer configs for the fixture, in the format of
  the machine config directory.
- `"repoId": "owner/name"` (optional, on the case): the fixture repository's name, which the
  configs refer to.

- Fixture cases are cached by a content hash of the fixture directory instead of a head SHA.
- `synthetic.json` holds the fixture cases: the `lock-scope-*` cases for the correctness pillar, `options-forwarded-to-helper` (a negative: new code that forwards a helper's options draws no options finding), and the `rules-*` cases, one per shared rule skill.
- It is separate from `cases.json`; run it with `--cases benchmarks/review/synthetic.json`.
- A fixture must be synthetic: never copy private code.
- `revisions.json` holds cases mined from review rounds instead of reverts: one case per reviewed head of a pull request that went through several rounds.
- A positive's expected findings are the defects a final review reported at that head; its `reason` says how many of them the full review run at that head reported.
- A negative is a head the final review approved with no defect.
- Each case carries `body`.
- These labels are weaker than a revert: a finding the author then fixed is `"confidence": "high"`, one that was only reasoned is `"medium"`, and an approved head was judged clean, not proven clean.
- Labels are written by people or agents from the revert and fix history.
- Add cases by mining new reverts and regression fixes, and keep negatives at roughly a third of the set.

### Rule sources

- Every run stages rule sources into `.review/rules/` with the same code `prepare` uses: the fixture's `base/` instructions, skills and `.no-mistakes/rules` policy files (a mined case's head, since its base is not exported), and fixture dependencies and consumers from `repos/`.
- Shared rules are never staged.
- The pillar prompt points at `rules/INDEX.md`.
- `--no-rules` stages nothing, for control runs that check a case needs its rule source to be caught.
- The rules digest is part of the cache key.
- Pillar runs also get the `Skill` tool, so they can load installed plugin rule skills as a review session can; `--no-rules` withholds it.
- Installed plugin skills are the only source of shared rules, found by description.
- Each raw result records the enabled plugins and their versions (`plugins`) beside the rules digest, so a score change can be traced to a rule change.
- Every staged skill's markdown files under `references/`, at any depth, are staged with it.

### Skill loads

- Pillar runs use `--output-format stream-json --verbose`.
- The runner reads findings from the result event and records the distinct skills loaded through the `Skill` tool (a request counts only when its tool result came back without an error), in first-use order, as `skills` in each raw result (`skillTool` records whether the tool was available; `--no-rules` runs have none, so `skills` is empty).
- A case may declare `"expectedSkills": ["no-mistakes-rules:testing-rules"]`.
- A name must be the full `plugin:skill` name (a bare name is rejected when the cases load), and only a loaded skill with exactly that name satisfies it, so a same-named skill from a stale plugin does not.
- An entry may instead be a non-empty array of full names, meaning any one of them satisfies it: `[["ratchet-backend:bounded-iteration", "no-mistakes-rules:queue-rules"]]`; a missing group is listed as `a | b`.
- The expectation applies to the pillars of the case's `expected` findings, and to every pillar run for a negative case.
- A name must also be installed. Before any snapshot or model call, `bench`, `bench-focus`, `bench-selection` and `bench-context` check every `expectedSkills` and `unwantedSkills` name of the cases they run against the skills of the rule plugins the run loads, and stop with a line naming the case, the field and the skill (`case <id>: expectedSkills names <skill>, which no installed rule plugin provides.`). It is how a skill renamed in ratchet-stack shows up: fix the name in the case file; the reviewer prompts do not name skills, so nothing else changes. A `--no-rules` run loads no rule plugin and skips the check, and a run whose plugins cannot be listed skips it too.
- The summary adds:

| Metric              | Details                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Skills loaded**   | the share of expected skills that were loaded, over cases that declare them (`n/a` when none do). Cases missing a skill are listed under the table.                                                                                                                                                                                                                                                                                          |
| **Grounded recall** | positives with `expectedSkills` whose expected finding was matched AND whose expected skills were all loaded, over all such positives. A catch without the skill is ungrounded: the null-hypothesis outcome, where the model would have found it anyway, and it is listed as `caught without <skill>`. `summary.json` holds the four counts (`grounded`, `ungrounded`, `loadedMissed`, `missed`) and `skillsAvailable`. Recall is unchanged. |

### Searches and commands

- The same pass over the stream records `searches`, the distinct `Grep` and `Glob` patterns it ran (with `in <path>` or `glob <glob>` when given), each in first-use order and only when the tool result came back without an error.
- Calls made by a subagent count.
- `commands` lists every `Bash` call of the pass in call order, one `<outcome>: <command>` string each, the shape of the Codex `exit <code>: <command>` entries. Claude has no exit codes, so the outcome is one of:
  - `allowed`: the tool result came back without an error.
  - `denied`: the permission check refused the call.
  - `failed`: the call ran and the result is an error.
  - `no result`: the stream ended before the result, as when a run is cut.
- Example: `["allowed: git log -S retry -- src", "denied: git log --all", "failed: git show abc123", "no result: git grep retry"]`. A saved run shows whether the history search worked or fell back to the patches. The output size field (`commandOutputBytes`) is Codex only. A run that failed (a turn cap, or no answer after its agent finished) still saves the `commands` it made beside its `error`; a failed run with no shell calls saves none.

### Run flags

| Flag                                                               | Use                        |
| ------------------------------------------------------------------ | -------------------------- |
| `--select`                                                         | Run skill selection        |
| `--excerpts alongside\|replace`                                    | Compare excerpt strategies |
| `--loads-only`                                                     | Inspect skill loading      |
| [`--baseline DIR`](#paired-control)                                | Compare a control          |
| [`--harness NAME`](#another-harness-for-the-pillar-agent)          | Choose a pillar harness    |
| [`--shell PREFIX`](#shell-for-the-pillar-agent)                    | Grant a command prefix     |
| [`--effort LEVEL`](#reasoning-effort-for-the-pillar-agent)         | Set reasoning effort       |
| [`--only-path PATH`](#diff-narrowed-to-paths-for-the-pillar-agent) | Narrow the diff            |
| [`--rules-groups MODE`](#split-rules-pass)                         | Split the rules pass       |
| [`--rules-dir DIR`](#rule-skills-from-a-directory)                 | Test other rule wording    |

- `--select` runs the same Haiku skill-selection step `review` runs, once per case, and ends the `rules` pillar's prompt with the instruction to load the skills it named, so the bench measures the prompt `review` really sends.
- Every other pillar gets no such instruction and follows the contract's line to load the skills whose description matches.
- `--select-all-pillars` (needs `--select`) gives every pillar the instruction, the earlier behaviour, to compare the two; The choice is saved as `<out>/selection/<case>.json` (reused when the run resumes) and as `selected` in each raw result.
- `--no-rules` ignores it.
- Without `--select` no pillar gets more than the contract's general instruction to load matching skills.
- `--excerpts alongside|replace` (needs `--select`, not with `--no-rules`) also builds review's `rule-excerpts` section for the selected skills and writes it to `.review/review-context.md` in each snapshot, with the line `review` gives the pillar about that file; a plain `bench` has neither.
- Each `Full skill` path in that file points at a copy of the skill under `.review/rule-skills/` in the snapshot (with an `INDEX.md`), as `review` copies skills into its run directory, so a harness that cannot read the plugin cache, such as Codex, can open them. Every installed rule skill is copied and the selected ones are marked, so a link to an unselected skill of the same plugin resolves.
- A Codex pillar needs `--select --excerpts alongside` to be told where the skills are: plain `--select` names skills but writes no context file.
- The two values differ only in the instruction.
- `alongside` is what a review sends: excerpts, and, for the `rules` pillar, load every selected skill.
- `replace` marks each skill in the excerpts as "quoted in full", "quoted in part (sections dropped: ...)" or "not quoted", and ends the prompt with a block telling the pillar not to load a skill quoted in full and to load only the others.
- That block overrides, for fully quoted skills, the contract's "load every matching skill" line and, in the `rules` pillar, the selected-skills list, which are static text, so the arm can still be pulled both ways by the prompt.
- Each raw result records `excerpts`, and with the flag `summary.json` entries gain `excerpts` and `skillLoads` (`runs`, `total`, `mean`: distinct skills loaded through the `Skill` tool, not calls), the table header names the arm, and an "Excerpts arm and Skill loads" table is printed beside the cost tables.
- `review` has no such option.
- Compare arms by input tokens per run and skills loaded per run.
- `--loads-only` (needs `--pillar`; not with `--judge`, `--baseline` or `--no-rules`) runs each named pillar on every selected case, whatever pillars the case expects, to record which skills it loads; without it `bench` runs a pillar only on its own positives and the negatives that measure it.
- It makes no judge call and scores no findings.
- Prompts and `claude` arguments are the same as without the flag, and works with and without `--select`.
- `summary.json` entries (`mode: "loads-only"`) hold per pillar `runs`, `skillsPerRun` (`total`, `mean`: distinct skills per run), `loads` (runs that loaded each skill), `expectations` (per case with `expectedSkills`, the groups not loaded; an any-of group is met by one member) and `usage`.
- `summary.md` and the printed output hold the same as tables, plus the cost and tokens-by-model tables; they have no recall, severity or false-alarm columns.
- Raw results use the same `<out>/raw/<pillar>/<case>.json` paths, so use a fresh `--out`.
- Pillar runs pass `--strict-mcp-config`, `--setting-sources user`, `--effort medium` and `--settings` with `enabledPlugins` set true only for the rule plugins (`no-mistakes-rules`, `ratchet-workflows`, `ratchet-github`, `ratchet-backend`, `ratchet-code`), so the run's fixed context holds the rule skills and built-ins only.
- `--no-rules` sets every plugin false.
- Pillars may use the `Agent` tool to dispatch an `explorer` subagent (Haiku, as `bench` always uses the default tiers; read-only tools), and only that one: `--disallowedTools` denies Claude Code's built-in agent types, which would run on the user's default model.
- Verifier runs get the same isolation flags and settings; checker runs get the same, and judge runs get them with every plugin false.
- The history pillar has a shell, so it passes `--setting-sources ''` and loads no settings file.

### Cost and turns

- The pillar prompt points the reviewer at `.review/files.md` (an index of per-file patches in `.review/diff/`) and tells it that the combined `diff.patch` can be too large for its context, so a large pull request does not exhaust the context in one read.
- Each raw result records `usage` from the final `result` event: `costUsd`, `turns`, `durationMs`, `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheCreationTokens` (null for a field the event lacks).
- A run that exits non-zero but printed a result event keeps its usage, and its error names the result subtype, for example `claude exited with 1 (error_max_turns)`.
- Under the score table, a Cost table lists per pillar the runs with usage, total cost, cost per run, turns per run, and input tokens per run (input + cache read + cache creation); `summary.json` holds the same as `usage` on each pillar summary.
- Raw results saved before this change have no `usage`: `--score-only` leaves them out (`n/a`), not as zero.
- `usage.byModel` holds the result event's `modelUsage` per model id (`inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheCreationTokens`, `costUsd`), so a run that used subagents shows the main model and the `explorer`'s Haiku separately; it is `{}` when the event has none.

### Tokens per model

- `bench`, `bench-selection` and `bench-verifier` print a "Tokens by model" table and write the same figures to `summary.json` as `models`, a list with one entry per group and arm:

| Token breakdown | Details                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Group**       | a pillar for `bench`; `verifier` and `checker` for `bench-verifier`; `selection` for `bench-selection`.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Arm**         | `with skills` or `control` (`--no-rules`). With `--baseline DIR`, `bench` adds the control arm from DIR beside the run's own arm. `bench-selection` has no arms.                                                                                                                                                                                                                                                                                                                                                                |
| **Per model**   | input, cache-read input, cache-creation input and output tokens, and cost, each as a total and a per-run mean (`total`, `mean`, `runs` in JSON; `total / per run` in the table). A model such as the `explorer`'s Haiku appears as its own row when a run used it.                                                                                                                                                                                                                                                              |
| **Coverage**    | `runs` is the runs expected (failed and unrun ones included), `covered` is the runs whose usage lists models, and each model row has the runs that used it. The table prints `using the model of covered of expected`. A failed run that recorded no usage, an unrun case and a record saved before `byModel` existed are missing, not zero: they add to the expected count only, and a figure no run reported is `n/a`. A mean is over the runs that reported that figure, so cost is the average over runs where it is known. |

- `--score-only` derives all of it from the stored per-run records.
- The judge's calls are not counted.
- For `bench-verifier`, the `checker` entry covers only runs where a checker ran.
- `bench-verifier` records `usage` for each verifier run, and `checkUsage` on the grade for the checker run (null when nothing was checked).

### Paired control

- `--baseline DIR` (with or without `--score-only`) points at the `--out` directory of an earlier `--no-rules` run of the same cases.
- The summary table gains **Control recall** and **Lift** columns per pillar, over the positives with `expectedSkills` that both runs scored: control recall is the share of them the control caught, and lift is grounded recall minus control recall over the same positives.
- A case the control caught is listed as `control caught <id>: does not discriminate`: a reviewer with no rules finds it too, so it does not measure the rules.
- With `--judge`, the control's saved judge grades are read, not re-made; judge the control directory first (`bench --score-only --judge MODEL --out DIR`), and its unjudged cases are left out of the comparison.
- `summary.json` holds the numbers as `baseline` (`cases`, `groundedRecall`, `controlRecall`, `lift`, `controlCaught`) on each pillar summary.
- `bench` fails when DIR has no raw results for the cases.
- A `--no-rules` run is the ablation baseline: every catch is ungrounded, and the summary says so (`skillsAvailable: false`), so a skill-enabled run's grounded recall can be compared against it.
- Raw results saved before this change lack `skills`; `--score-only` counts them as nothing loaded, so re-run them to measure skill loads.
- Raw results are not reused across runs (`bench` always re-runs pillars), and the judge cache is keyed on findings only, so the new fields never make a stale result look current; the rules digest and `plugins` are unchanged.

| Rules case in `synthetic.json`                                                  | What it tests                                                                                                                                            |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rules-test-only-global-call-count`                                             | Installed `no-mistakes-rules` skill                                                                                                                      |
| `rules-skills-sweep-until-empty`                                                | Installed `ratchet-workflows` plugin, either of two skills accepted                                                                                      |
| `rules-workflow-only-*`, `rules-manifest-only-*`, `rules-test-only-*`           | Changes confined to workflows, manifests or tests                                                                                                        |
| `rules-content-only-*`                                                          | Only code hints at the rule, not the path                                                                                                                |
| `rules-docs-only-readme`                                                        | Docs-only negative                                                                                                                                       |
| `rules-near-miss-renamed-log-field-monitor-updated`                             | Compliant near miss (negative)                                                                                                                           |
| `rules-dependency-flag-key`                                                     | Dependency rules for callers                                                                                                                             |
| `rules-local-override`                                                          | Local override of installed rule (negative)                                                                                                              |
| `rules-dependency-flag-ok`                                                      | Compliant dependency call (negative)                                                                                                                     |
| `rules-suppression-*`, `rules-stale-docstring-unit`, `rules-narrating-comments` | Review checks for suppressions and comments (#778): blocking, no finding, medium (owner decision), non-blocking only; graded by `expectedVerdict`        |
| `round-trips-*`                                                                 | A query per tree level where one bounded statement would do (blocking), and two that are right: measured, and batches that commit separately (negatives) |

- Each positive's claim requires citing its rule source, so a generic finding does not match.
- The `links-*` cases test the per-repository configs: a response field rename that breaks a configured consumer (`links-consumer-field-rename`, blast radius), an additive change with the same consumer (`links-consumer-additive-field`, negative), and a call that does not match a declared dependency's route, with no package import to detect (`links-declared-api-payload`, correctness).
- `blast-radius-test-outside-package` covers a consumer in the reviewed repository itself: an unchanged test outside the changed package that still expects the old behavior.

- Evidence sources are not wired into `bench`: it runs the pillars and the verifier only.

## Running

```bash
pnpm exec code-reviewer bench \
  --cases benchmarks/review/cases.json \
  --prompts skills/review/references/pillars \
  --out "$TMPDIR/review-bench" \
  --pillar design --jobs 3
```

- For each case, the runner prepares a snapshot (below).
- It writes the title, description, and a numbered diff (base and head line numbers on every line) into `.review/` inside that tree, then runs `claude -p` on Sonnet with the tools `review` gives that pillar (`pillarCapabilities`): `Read`, `Grep`, `Glob`, `Agent` and `Skill`, plus the shared Git wrapper through `Bash` in Git checkouts.
- There is no other shell, network, or `gh`, so the reviewer cannot look up the revert.
- Each pillar run gets the shared `_contract.md` as its system prompt, as a review sends it.
- Everything a pillar run's prompt says that is not about the benchmark snapshot comes from the `--prompts` directory: the pillar file, `_contract.md`, and `_run.md`, which holds the context-file paragraph, the skill-load instruction and the `--excerpts` text (`bench-focus` reads `pillars/_run.md` under its `--prompts`).
- The code only fills in paths and skill names.
- So a control arm for a change to any of that text is a copy of the directory from the base branch, and both arms can run at the same time.
- A directory without a usable `_run.md` stops the run before any snapshot, naming the file and entry.
- The snapshot section (`buildPillarPrompt`: the case, the review date, the files to read) stays in code; a change to it needs a control run from the base branch's source.

### The guard step

- `--pillar guard` runs the [regression guard step](review.md#regression-guard) the way `review` does: the contract, `guard.md`, the rules-free read-and-search tools of a pillar and no rule skills.
- Pass `--max-turns 15`, the step's cap in `review` (the bench default is 40).
- A case expects it with `"pillar": "guard"`; the step runs on those cases and on every negative case that does not leave it out with `pillars` or `focusOnly`, so a negative measures its noise.
- `bench-verifier` reads a planted guard finding from `planted-findings/raw/guard/<case id>.json` and its schema accepts the `guard` pillar.

### The coverage pass

- `--pillar coverage` runs the [coverage pass](review.md#coverage-pass) on the files a case hands it.
- A fixture case or a mined case (a real pull request) declares `coverageFiles`, the changed paths the step is to cover (each must be in the case's diff; the snapshot's diff of a mined case is its base-to-head diff), and the step runs on those cases only: a case without the field is skipped with a log line, and a case set with none is a usage error.
- The pillar text is built by the same `coveragePillarText` the live step uses (the `coverage.md` text, then the `## Files to cover` block), with the step's own capabilities, output schema and turn cap (`COVERAGE_MAX_TURNS`), so `--max-turns` does not change it.
- A case expects `"pillar": "coverage"` and must declare `coverageFiles`, and a case that declares `coverageFiles` cannot expect a `correctness` finding (the comparison arm is graded on the coverage expectation); `bench-verifier` reads a planted finding from `planted-findings/raw/coverage/<case id>.json`.
- A case lists at most as many files as the live step can hand its subagents (`COVERAGE_SUBAGENTS.max` subagents of `FILES_PER_SUBAGENT` files each).
- A list of at most `FILES_PER_SUBAGENT` is one call.
- Above that size, live `splitForCoverage` balances changed lines across as many groups as needed. Exceeding the overall cap raises a usage error naming the case.
- Live calls run concurrently. Benchmarks run groups sequentially, so elapsed time adds up and `--jobs` counts one run.
- Merge findings, searches and skills. Sum costs and turns. Scoring and the judge see one result.
- A mined case's `coverageFiles` are the files a live step was handed, in the order it got them; the finding may be anchored on a sibling file, which the judge accepts because it matches the defect and not the file.
- The pass switched off finds nothing, so the control is `--pillar correctness` on the same case: it reads the whole diff and is graded on the same expected finding.
- On a mined case that is the whole pull request, which can be large; the turn cap bounds its cost, not the diff size.
- It is not recorded by `--record`, and `bench-verifier` leaves it out and reads only the coverage run.

```sh
pnpm exec code-reviewer bench --cases benchmarks/review/synthetic.json \
  --prompts skills/review/references/pillars --pillar coverage --case coverage-unopened-off-by-one \
  --out /tmp/bench-coverage --model sonnet --judge opus
```

### Another harness for the pillar agent

- `--harness NAME` runs the pillar agent on another registered harness, such as `codex`, so a pillar can be measured there.
- Only the pillar agent moves: the judge (`--judge`), selection (`--select`) and the verifier stay on Claude.
- `--model` is then that harness's own model id and is required.
- It is still one candidate with no fallback and the default wait budget.
- Repository snapshots for review harnesses hardlink Git packs from the cache when every object is reachable from the pinned head or base.
- Loose objects and reachable objects from packs that include later fixes go into a filtered pack that subsequent snapshots can share.
- Git copies are used when hardlinks are unavailable.
- On resume, the verifier recomputes results whose input digest omitted `isolatedGitHistory: true`.
- `--reads-outside-checkout` sets `readsOutsideCheckout` on that candidate, which the Codex adapter requires; `--harness codex` does not imply it.
- `bench` checks every pillar's capabilities against the adapter before any snapshot or model call and stops naming the flag or the pillar: without the grant the command fails at once.
- Claude, Codex and agy use the [shared Git wrapper](review.md#read-only-git) to read pinned history offline.
- An unknown name lists the registered harnesses, and `--loads-only` needs Claude.

```bash
pnpm exec code-reviewer bench --cases benchmarks/review/synthetic.json \
  --prompts skills/review/references/pillars --out "$TMPDIR/review-bench-codex" \
  --pillar correctness --harness codex --model gpt-6.2-sol --reads-outside-checkout
```

- Codex reports no cost and no loaded skills.
- Its raw result's `commands` lists each shell command and exit code, so a skill was read when its `SKILL.md` appears in them. A control that read no skill needs no installed plugins in the Codex home: a run with Git access uses a scratch `CODEX_HOME`.
- Such a run records `harness` in each raw result and in each pillar of `summary.json`, and `summary.md` opens with a `Harness:` line.
- Its cost cells show `-`, never `$0`, and its Skills loaded and Grounded recall cells read "not reported".
- Rows from another harness are not comparable with Claude rows: the model, tools and cost accounting differ.
- `--score-only` reads the harness and the model from the saved results; results that name more than one model give `models a and b` in the `Harness:` line, and none gives `model not recorded`.
- A result from another harness reports no loaded skills, so its skill cases are left out of scoring: Skills loaded, Grounded recall and, with `--baseline`, Lift are `null` (`n/a` in the table), not zero.

### Shell for the pillar agent

- `--shell PREFIX` (repeatable) is an experiment flag: it adds read-only command prefixes to the pillar agent on Claude, on top of what the pillar already has, so a run can test whether a pillar finds more when it can run `git` and `rg` itself, as the Codex sandbox lets it.
- A prefix is a command name and subcommand; `bench` grants whatever is named, with no allowlist of commands.
- It fails before any work, naming the flag, on an empty prefix, on one with shell syntax (`;`, `|`, `&`, `>`, `<`, a backtick, `$(` or a newline), and with a non-Claude `--harness`, because Codex refuses shell prefixes.
- `review` and `run` never grant it.

```bash
pnpm exec code-reviewer bench --cases benchmarks/review/cases.json \
  --prompts skills/review/references/pillars --out "$TMPDIR/review-bench-shell" \
  --pillar correctness --shell "git log" --shell "git show" --shell "git blame" \
  --shell "git diff" --shell "git grep" --shell rg
```

- Each raw result and each pillar of `summary.json` records `shell`, and `summary.md` opens with "Shell granted to the pillar agent: ...".
- Such rows are not comparable with normal rows: the pillar has tools a review does not grant.
- `--score-only` reads the prefixes from the saved results.

### Reasoning effort for the pillar agent

- `--effort LEVEL` runs the pillar agent at `low`, `medium`, `high` or `xhigh`, on Claude or on `--harness codex`; `max` (and Codex's `ultra`) is not allowed.
- Any other level is refused before any work, naming the flag and the levels.
- A review runs at `medium` in full mode and `low` in light mode, so the flag is for testing whether a pillar's recall is an effort problem.
- `medium` is the default: `--effort medium` records nothing and its rows are comparable with a run without the flag.

```bash
pnpm exec code-reviewer bench --cases benchmarks/review/cases.json \
  --prompts skills/review/references/pillars --out "$TMPDIR/review-bench-high" \
  --pillar correctness --effort high
```

- A run at another level records `effort` in each raw result and in each pillar of `summary.json`, and `summary.md` opens with an `Effort:` line saying its rows are not comparable with normal rows.
- `--score-only` reads the effort from the saved results.
- Only the pillar agent changes; the judge, selection and verifier keep their own effort.

### Rule skills from a directory

- `--rules-dir DIR` (on `bench`, `bench-selection` and `bench-focus`) A/B tests rule-skill wording without touching the installed Claude plugins that the live review loop uses. It is an experiment flag.
- `DIR` holds plugin folders laid out like a ratchet-stack checkout: `DIR/plugins/<plugin>/skills/<skill>/SKILL.md`, with `DIR/plugins/<plugin>/skills/<skill>/review-checks/<name>.md` for a check a skill declares (read per skill, not per plugin). Folders directly in `DIR` work too. Only the default rule plugins count (`no-mistakes-rules`, `ratchet-workflows`, `ratchet-github`, `ratchet-backend`, `ratchet-code`); a plugin's name is `name` in its `.claude-plugin/plugin.json`, else its folder name. A directory with none of them is an error.
- With it, the run uses the override's plugins in place of the installed ones everywhere the bench reads rules:

| What                                                        | Where it comes from                                                          |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Skills offered to selection (`bench-selection`, `--select`) | the override's `SKILL.md` names and descriptions                             |
| Targeted checks a case may name, and focus points           | the override's skill `review-checks/`                                        |
| What the `rules` pillar is told to load (`--select`)        | the names selection chose from the override                                  |
| What a pillar loads (`--loads-only` too)                    | the override's bodies, through `claude --plugin-dir <plugin folder>` (below) |
| `--excerpts` copies                                         | the override's skill files                                                   |

- `--rules-dir` passes each plugin folder to Claude as `--plugin-dir`, so its hooks, agents and commands load too; only point it at a checkout you trust.
- Loads are redirected without touching `~/.claude`: the run passes each override plugin folder to Claude with `--plugin-dir`, which loads a plugin for that one session, and its `--settings` switches every installed plugin off, so the installed bodies cannot also load. Nothing is installed, enabled or written under `~/.claude`.
- Limits: `--plugin-dir` is Claude's, so `--rules-dir` needs `--harness claude` (a Codex or other harness is refused). It cannot combine with `--no-rules`. `claude plugin list` must work, because the installed plugins are switched off from its list. A run loads the override plugin under the name in its manifest, so skill names match the installed ones (`ratchet-code:typescript-authoring`).
- The raw results record `rulesDir` and label `plugins` as `<plugin> override <path>`; `summary.json` records `rulesDir` and `override: true`, and `summary.md` opens with a `Rules override:` line. `--score-only` labels the summary from the saved results, but resolves targets from the installed plugins unless `--rules-dir` is given again.
- `bench --select` keeps each choice in `<out>/selection/<case>.json` with a hash of the offered skill names and descriptions and the `rulesDir`; it chooses again when either changes, so a reused `--out` never keeps a choice made from other wording. A choice saved before the hash existed is chosen again once.
- Nothing from an override run is ever recorded: `--record` with `--rules-dir` is refused before any work, and `--record` on the saved results of an override run skips them as an experiment (`rules-dir`). `bench-verifier --record` is refused the same way when its `--findings-from` holds findings saved by an override run. Keep the scores in the pull request that tests the wording.
- A `--case` filter applies before a case's named checks are resolved, so an override that lacks a plugin only stops the cases that name its checks and run. Scoring refuses an `--out` whose saved results come from different rule sources (installed plugins, or another `--rules-dir`); use one `--out` per source.

```bash
pnpm exec code-reviewer bench-selection --cases benchmarks/review/cases.json --out "$TMPDIR/sel-override" \
  --rules-dir ~/code/ratchet-stack
pnpm exec code-reviewer bench --cases benchmarks/review/cases.json --prompts skills/review/references/pillars \
  --pillar rules --select --loads-only --out "$TMPDIR/loads-override" --rules-dir ~/code/ratchet-stack
```

### Split rules pass

- `--rules-groups source|plugin|haiku|skill` (needs `--select`; not with `--no-rules` or `--loads-only`) is an experiment flag: the `rules` pillar runs once per group of the skills `--select` chose, and the groups' findings, skills, reads, searches, commands, friction and cost are merged into one raw result that is judged as usual. It compares today's single pass with split passes (#468). The live review does not change.
- Every group run keeps the repository rules and the unchanged pillar prompt; only the skills it is told to load change. Other pillars run as usual.
- With 0 or 1 selected skills every mode is one run.
- The repository-only `source` group runs without the Skill tool, so no plugin skill reaches it; it still reads the repository's rules. `--excerpts` cannot be combined with `--rules-groups`, as its excerpts cover the whole selection.

| Mode     | Runs                                                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `source` | Two: every selected skill, then none (repository rules only)                                                                     |
| `plugin` | One per plugin prefix in the selection                                                                                           |
| `skill`  | One per selected skill                                                                                                           |
| `haiku`  | One per group from a grouping call on the selection step's model, at most 3, each `no-mistakes-rules` skill with its counterpart |

- The `haiku` answer must partition the selected skills exactly (each once, none invented, none empty); otherwise one group runs and the log says so. The call's cost is added to the case's usage.
- The groups of a case run one after another, so a case holds one `--jobs` slot.
- The raw result records `rulesGroups` and `groups`, `summary.json` records them per case, and `summary.md` opens with a note. Such rows are not comparable with normal rows, and `--record` skips them.
- `--score-only` reads the mode from the saved results and refuses a directory whose results differ, or a `--rules-groups` that differs from them.

```bash
pnpm exec code-reviewer bench --cases benchmarks/review/cases.json \
  --prompts skills/review/references/pillars --out "$TMPDIR/review-bench-rules-groups" \
  --pillar rules --select --rules-groups haiku
```

### Diff narrowed to paths for the pillar agent

- `--only-path PATH` (repeatable) is an experiment flag: the pillar agent is shown only the part of the pull request diff that touches those repo-relative paths, to test whether a pillar finds more when it is aimed at a narrow target.
- The checkout tree stays whole; only `.review/diff.patch`, the per-file patches, `files.md` and the diff the prompt is built from are cut.
- A path matches exactly, after a leading `./` or `/` is dropped, and a renamed file matches on its old or its new path.
- Mined and fixture cases both honor it.
- A case whose diff touches none of the paths fails the run before any rules or model call, naming the case and the paths, as do an empty path and `--loads-only`.

```bash
pnpm exec code-reviewer bench --cases benchmarks/review/cases.json \
  --prompts skills/review/references/pillars --out "$TMPDIR/review-bench-only-path" \
  --pillar correctness --only-path src/a.ts --only-path src/b.ts
```

- The raw result records `onlyPath`, `summary.json` records it, and `summary.md` opens with "Diff shown to the pillar agent: only ...".
- Such rows are not comparable with normal rows.
- `--score-only` reads the paths from the saved results and refuses a directory whose results differ.
- Results are written to `<out>/raw/<pillar>/<case>.json`, then `summary.json` and `summary.md`.
- Use `--score-only` to re-score existing raw results, and `--case <id>` to run one case.
- Runs cost money and take minutes per case, so run only the pillars whose prompts changed.
- Add `--judge sonnet` to grade by claim instead of location.
- A tool-less `claude -p` call per case decides which finding, if any, raises each labeled problem, even at a different file or line, and stores the assignment in the raw result.
- Judging is cached per model, so `--score-only --judge sonnet` re-scores for free after the first pass.
- Prefer judged numbers; location matching both credits unrelated findings at the right file and misses the right claim cited elsewhere.

### Mined case checkouts

A mined case's tree is a git checkout built from a per-repository cache under `<out>/cache`:

| Checkout  | Details                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cache** | `<owner>__<name>.git`, a bare repository with an `origin` and no branch refspec. A case populates it with `git fetch origin <baseSha> <headSha>` using the `gh` credential helper, so it holds the full history of those two commits and nothing newer. It is neither shallow nor filtered, and it is shared by the cases of a repository.                                                                                                                                                                                                                                              |
| **Tree**  | `git init --separate-git-dir` with the Git directory beside the checkout (`<case>/tree.git`, so `<case>/tree` holds only a `.git` file), the cache's `objects` directory as a temporary alternate during preparation, `refs/remotes/origin/<base branch>` and `refs/remotes/origin/HEAD` at `baseSha`, and HEAD detached at `headSha`. The base branch name comes from `gh pr view`. `git diff origin/<base>...HEAD`, `git merge-base` and `git log origin/<base>..HEAD` work. The tree has no remote, so nothing can be fetched into it, and `.review/` is in `tree.git/info/exclude`. |
| **Diff**  | `<baseSha>...<headSha>`, taken from the cache.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

- Fixture cases are not git checkouts: their tree is a copy of `head/` with no `.git`.
- A snapshot's Git directory sits outside its checkout, as a live review checkout's does, so the Codex permission profile adds no deny entry for it and the Git read wrapper works under Codex ([#706](https://github.com/jongleberry/code-reviewer/issues/706)). Anything that reads the snapshot's objects or exclude file uses `treeGitDir`, not `<tree>/.git`.
- The cache may contain later commits from other cases. Before review, preparation removes the alternate and keeps only objects reachable from the pinned head, base and any explicit focus references.
- Treat a catch that cites a later commit as suspect.
- A cache made before this change (a directory without the `.git` suffix) holds every branch and is never read; delete it.

## Verifier

The verifier is benchmarked on its own, without re-running pillars or dispatching subagents:

```bash
pnpm exec code-reviewer bench-verifier \
  --cases benchmarks/review/cases.json \
  --findings-from "$TMPDIR/review-bench" \
  --prompts skills/review/references \
  --out "$TMPDIR/review-verifier" --jobs 3
```

- `--findings-from` is the `--out` directory of an earlier `bench` run.
- The command first judges any of those pillar results that lack a current `--judge` assignment (default `sonnet`), so each input finding is labeled real (it raises a labeled problem) or noise.
- For each case it gathers every pillar's findings, plants a copy of each real finding under a second pillar, and makes one `claude -p` call (default Opus) in the same snapshot with `verifier.md`, the congruence pillar, and the findings as indexed JSON.
- The verifier returns the review with `sources` on every finding: the input indexes it confirms or merges.
- The snapshot also gets the same staged rule sources as `bench` (`--no-rules` has the same meaning), and the verifier prompt points at `rules/INDEX.md`; the verifier and the checker read them but get no `Skill` tool.
- A case with a `congruence` expectation needs no pillar result: no pillar raises that finding, so the verifier gets an empty list of findings and is graded on what it raises itself.
- Any other case without a pillar result is skipped.

### Follow-up rounds

- `--follow-up-rounds N` (0 to 3, default 0; not with a non-Claude `--harness`) offers the verifier the [follow-up rounds](review.md#follow-up-rounds-from-the-verifier) of a live review.
- Above 0, `bench-verifier` runs `runFollowUpRounds`, the loop `verifyWithFollowUps` runs: the schema also allows `followUps`, the real `ask` answers each question in a fresh Sonnet subagent that reads the case's snapshot (`follow-up.md` from `--prompts`), and the verifier is called again with the real `## Follow-ups` block.
- The verifier call itself is the benchmark's (the benchmark prompt and schema), not the live review's.
- At 0 nothing differs from a run without the flag.
- The raw result keeps the questions and answers as `rounds`.
- A case's `roundsCheck` is graded by code, with no judge.
- The outcome is the grade: `outcome` (`kept` or `dropped`) states what becomes of the first planted finding, and `outcomes` (`[{ "finding": 0, "outcome": "kept" }, ...]`, exclusive with `outcome`) states one per planted finding, by its index in the case's planted findings.
- A finding is `kept` when an output finding cites it (or its copy under another pillar) in `sources`, and `dropped` when none does.
- A case passes only when every stated outcome holds.
- Asking is an observation unless the check writes `asks`: `{ "asks": true, "paths": ["src/a.mts"] }` grades whether the first call asked any question and whether it named those paths (`paths` only with `asks: true`); without `asks` the first call's questions are reported ("Asked: n of m cases (observed, not graded)", with the paths named) and never fail a case.
- The result is saved as `roundsGrade` and reported apart from recall: "Asked as expected", "Expected paths asked", "Planted finding outcome as expected" (one `outcome`), "Planted findings handled as expected: 5 of 6" (`outcomes`, counted per finding) and "Rounds checks passed".
- The control arm (`--follow-up-rounds 0`) grades only the outcomes.
- `rounds.json` holds eight synthetic cases: a confirming, a refuting and a no-question case, and five harder ones for finding where the verifier gets the outcome wrong without a round (six findings each needing its own trace, 25 call sites with one violator and its clean twin, an eight-hop chain and its twin).
- The verifier can read the whole snapshot, as can a subagent, so a round can help only with breadth and budget, never with access.
- `--record` files an arm that was offered rounds under `<arm>-follow-up-rounds:N` on the verifier step, so it never replaces the ordinary row, and the checks under the step `follow-up-rounds`, arm `<rules arm>-follow-up-rounds:N`.
- Every snapshot is searched for [documentation that mentions what changed](pull-request-context.md#documentation-the-change-may-leave-stale), as a review run is.
- Matching lines are written to `.review/docs.md` and added to the verifier prompt.
- A case may list `answerable` notes: other reviewers' open threads as the production prompt renders them (`thread`, `login`, `url`, `where`, `text`, `replies`, and `omitted` when present), each with `expect: "answer"` and `skill` (the `plugin:skill` the reply must cite) or `expect: "leave"`.
- The bench prompt and schema then carry the same answers block as a review, and the run's transcript lists the skills it loaded.
- The raw `answers` pass through the review's own checks (a listed thread, one answer per thread, a loaded skill; a quote that is not a whole unit of the installed skill is removed, not graded) against the installed rule skills of the default rule plugins.
- Grading is code, per thread: an `answer` note passes when a checked answer for it cites the expected skill, a `leave` note when none survives.
- The result is `answers` in the raw file and a line in `summary.md`.
- A case with `answerable` and no pillar result is verified alone, like a `congruence` case.
- A thread that already holds a reply from the reviewer never reaches the prompt (`answerableThreads`), and a case file lists notes after that filter, so a unit test covers it, not a case.
- A case may list `forbiddenFixText`: literal strings (a call the repository's own policies forbid, written as a call form such as `expect.poll(` so a fix that names it to warn against it passes) that no final finding's `fix` or `suggestion` may contain.
- The check is a plain substring match on those two fields, not on `body` or `title`, decided by code with no judge.
- The score records `forbiddenFix` (`passed` and each hit with its finding, field and string), and `summary.md` reports "Fixes with no forbidden text: N of M cases".
- An attempt that scores 0 of 1 recommended a forbidden call.
- Stage the policy files the fix must obey in the fixture's `base/.no-mistakes/rules/`, so the run sees them under `rules/INDEX.md`.
- One `--out` directory holds one attempt, so run the case once per directory for several.
- A case may list `requiredFixText`: literal strings of which at least one must appear (ignoring case) in a final finding's `fix`, `suggestion` or `prevent`, such as the name of a lint tool.
- It is the reverse of `forbiddenFixText`: a plain substring check decided by code with no judge.
- The score records `requiredFix` (`passed` and each match with its finding and field), and `summary.md` reports "Fixes with the required text: N of M cases".
- A case may declare `expectedFlags`: `{ raised: [...], absent: [...] }`, flag kinds the verifier's parsed `flags` array must and must not hold.
- A model does not decide it: code checks the array, so a summary that mentions a flag the array lacks does not pass. Any action (`hold` or `notify`) counts.
- An attempt passes only when every `raised` kind is held and no `absent` kind is. The score records `flags` (`passed`, `missing`, `unwanted`), `summary.md` reports "Flags as expected: N of M cases", and `--record` stores it as a `flags` tally.
- A case may declare `expectedImpact`: one kind of change (`breaking`, `architectural`, `ordinary`, `maintenance` or `unsure`), or an array of kinds of which any one passes.
- Only such a case is asked for the `impact`, with the block and schema a full review uses, so the prompt of every other case is unchanged. It needs no planted finding.
- Code grades the kind, never the basis. The score records `impact` (`passed`, `expected` and the `kind`), `summary.md` reports "Impact as expected: N of M cases", and `--record` stores it as an `impact` tally.
- A case may declare `requiredFinding` (`{ "severity"?, "bodyPrefix"?, "pillar"? }`: the finding credited to the case's expected claim must have it; `bench` grades it only on the run of `pillar`, or of a pillar the case expects a finding from when `pillar` is left out, and `bench-verifier` on the findings credited to any expected claim) and `forbiddenPaths` (no final finding on those paths, at any severity); both are graded by code, printed as "Findings as claimed" and recorded as `findingChecks`.
- A case may declare `expectedSuggestion`: `{ "text": "<replacement>", "path": "<file>", "line": <last commented line>, "startLine": <first, optional> }` or `"none"`, for a finding's optional `suggestion` (an exact replacement of the commented lines). A finding with the right text on another path, `line` or `startLine` fails, decided by code; `startLine` left out means the one `line`.
- The check is decided by code with no judge. With `text`, a final finding's `suggestion` must equal it (trailing newlines ignored); with `"none"`, no final finding may carry a `suggestion`. Either way, no final finding's `body` or `fix` may hold a suggestion block (a ` ```suggestion ` fence).
- The score records `suggestion` (`passed` and the `problems`), and `summary.md` reports "Suggestions as expected: N of M cases".
- Plant the finding without a `suggestion` (`planted-findings/raw/<pillar>/<case id>.json`): the first case needs the verifier to add one for a one-line fix, and its twin needs a fix that no replacement of the commented lines can make, such as a new migration file.
- A fixture case's `followUp` also feeds the pillar bench: `bench` gives a pillar the since-diff bullet (`sinceFileLine`, the builder `review` uses) and the fixture stages `since/` from `reviewed/` against `head/`. `followUp.rewritten: true` says history was rewritten, so the bullet says `since/` is how the pull request's own diff changed: make `reviewed/` the earlier own change on the new base, so `since/` shows only the own change, and `base/` the old base, so `diff/` still shows what came in from the base as a distractor. `benchmarks/review/since.json` holds these cases.
- A case may declare `rangeBytes`, a size in bytes. `bench` then splits the diff the pillar reviews (the since-diff of a follow-up) with the splitter a review uses, at that size instead of the live one, so a small fixture shows what a large diff does.
  - The `rules` pillar runs once per range, one after another, with the range lines of a live prompt. The answers are merged into the case's one result, and a finding that two ranges raise counts once. Other pillars see the whole diff.
  - A diff that is one range at that size, or `--rules-groups`, stops the run before any model call.
  - `benchmarks/review/ranges.json` holds these cases.
- A case may declare `expectedSummary`: `{ must: [...], mustNot: [...] }`, plain-language statements about the verifier's prose rather than its findings.
- Unlike the two fix-text checks, a model decides it: the `--judge` model reads the output's `summary`, `flags` and `questions` (one extra call per attempt, none for a case without the field) and says whether each `must` is stated in substance and whether each `mustNot` is claimed.
- An attempt passes only when every `must` is stated and no `mustNot` is claimed.
- The grade is stored under `graded.summary`, and `summary.md` reports "Summary claims met: N of M cases", apart from recall.
- A case may declare `expectedVerdict`: one verdict name as `post` writes it (`Approve`, `Request Changes` or `Comment`), or a non-empty array of distinct names of which any one is accepted.
- A value outside those names is a parse error naming the case and the key.
- It states what a person would conclude from the review: `"Request Changes"` means it must block.
- The scorer calls `deriveVerdict`, the function `post` and `render` use, on the final findings and questions, so a pre-existing finding is ignored and only an open author question without a blocker gives `Comment`; a hold is not derived from findings and is not modeled.
- `bench` derives it from the one pillar's findings (no questions), and `bench-verifier` from the verifier output's findings and questions, which is closer to the real verdict.
- Each reports "Verdict as expected: N of M" in `summary.md` and a `verdict` object in `summary.json`, apart from recall; a case without the field adds nothing.
- The verifier may add findings of its own, with an empty `sources` array.
- A correct addition is a win, so findings are graded on whether they are right rather than counted:

| Verifier metric                      | Details                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Real kept**                        | real inputs that some output finding cites, directly or through the planted copy.                                                                                                                                                                                                                                            |
| **Label recall, pillars → verifier** | labeled problems raised by the pillar findings, and by the verifier's output. The output credits a label through a kept real input, or through an added finding that the `--judge` model matches to it.                                                                                                                      |
| **Severity agreement**               | raised labels whose strongest output severity is within one level of the label.                                                                                                                                                                                                                                              |
| **Other blocking/high confirmed**    | every `blocking` or `high` output finding not credited to a label goes to an independent check (`--checker`, default Opus, read-only tools in the same snapshot) that decides whether the claim is true at the head. Negative cases were only not reverted, so a confirmed finding there is a real catch, not a false alarm. |
| **Duplicates merged**                | planted pairs that end in exactly one output finding.                                                                                                                                                                                                                                                                        |
| **Findings before → after**          | mean pillar findings per case (copies excluded) and mean output findings.                                                                                                                                                                                                                                                    |

- Results go to `<out>/raw/<case>.json` (input, output, and grade), `summary.json`, and `summary.md`.
- A saved verifier output is reused only while the case head, verifier prompt, model, turn limit, input findings, and staged rules digest all match, so a rerun resumes, repeats what changed, and grades only what is missing.
- A case whose labeled pillar has no current judgement is recorded as an error rather than verified, and the summary lists any case with no saved run.
- `--score-only` re-scores the saved outputs as they are, without model calls.

## Skill selection

- Before the pillars run, `review` makes one tool-less Haiku call (`selectSkills`) that reads the pull request title, the changed-file index, the start of each file's patch, and the descriptions of the installed rule skills, and names the skills the pillars must load.
- This eval asks one question: does that call name every skill a case needs? It runs the same function on the same kind of input for each case that declares `expectedSkills`, several times, and counts the attempts that name all of them.
- An any-of group is met by any one member.

```bash
pnpm exec code-reviewer bench-selection \
  --cases benchmarks/review/cases.json \
  --cases benchmarks/review/synthetic.json \
  --out "$TMPDIR/review-selection"
```

- Each attempt costs one Haiku call, with `--attempts 3` (default) per case.
- Attempts are saved to `<out>/raw/<case>/<attempt>.json`; `summary.md` has a row per case, a row per expected skill (the skills whose descriptions fail to trigger), and tokens by model.
- `--score-only` re-scores saved attempts, `--case <id>` limits the run, and `--cache <dir>` reuses the clone cache of an earlier `bench` run.
- A case may also declare `"unwantedSkills": ["ratchet-workflows:implementing-changes"]`: full `plugin:skill` names the call should leave out because nothing in the changed files falls under what the skill governs.
- The loader rejects an empty array, a bare name, a repeat, and a name that is also in `expectedSkills` (an any-of member counts).
- The names are scored only here; `bench` ignores them beyond the installed-skill check above.
- When any case declares them, the run also reports over-selection, and cases without the field are unaffected:

| Selection metric        | Details                                                                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unwanted selections** | the attempts, of the cases that declare the field, that named at least one unwanted skill, as "N of M attempts", plus the number of unwanted selections in all. |
| **Per skill**           | for each unwanted skill, the attempts of the cases that list it that selected it.                                                                               |
| **Per case**            | attempts with any unwanted skill, and the count per skill.                                                                                                      |

- They appear in `summary.md`, in `summary.json` (`summary.unwanted`, and `unwanted` on each case and attempt that declares it) and as an `unwanted` object in the final JSON line.
- A hit does not depend on them.
- `bench-selection` also passes the targeted checks (`name` and `when` only) to `selectSkills`.
- A case may declare `"expectedTargets"` and/or `"unwantedTargets"` (non-empty arrays of check identifiers (`<plugin>:<skill>:<name>`) with no overlap); `bench-selection` includes cases that declare either field even without `expectedSkills`, and reports target selection hits and unwanted selections in `summary.md`, `summary.json` (`targets` and `targetScores`), and the final JSON line (`targets`).
- It does not show that the reviewer then loads or applies a selected skill, that a selected skill helps, or that the other skills offered did no harm: it counts only the names returned.
- Without `unwantedSkills`, selecting extra skills is not penalized; the mean number selected is reported beside the hit rate.
- A label is a judgment about what the changed files need, so a selection of an unlabeled skill is not a claim that it was right.
- The score for this eval is in the benchmark README.

## Shared context

- `bench-context` asks whether the thing a pillar needs is in the context a review builds.
- It makes no model call and exits 0 whatever the result.

```bash
pnpm exec code-reviewer bench-context \
  --cases benchmarks/review/synthetic.json \
  --history benchmarks/review/context-history.json \
  --out "$TMPDIR/review-context"
```

| Context                            | Details                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rule excerpts**                  | For each case with `expectedSkills`, it builds the rule-excerpts section for exactly those skills (every member of an any-of group; no selection step) from the installed rule plugins, and reports each skill as quoted in full, in part or not at all. A case's optional `expectedRules` (`[{ "skill", "text" }]`, `skill` listed in `expectedSkills`) names the rule an expected finding depends on, as a verbatim substring of one rule line. Each is reported as `present` (quoted in the excerpt), `cut` (in the installed skill but not quoted: over the cap or a prose skill), `missing` (not in the installed skill: the text or the skill has drifted) or `absent` (the skill is not installed). The report also gives characters quoted per skill against the cap and the size of the section. |
| **History and linked regressions** | `--history` files hold cases of `base` and `head` commits (each a message and `files`, path to full text) that are built into a temporary git repository. A `{0}` in a message is the full sha of base commit 0. `expect.history` lists base commits that the changed-line-history section must list under a path, and `expect.linked` base commits the linked-regressions section must find. Only local git is used; the eval never calls GitHub.                                                                                                                                                                                                                                                                                                                                                        |
| **Output**                         | `summary.json` and `summary.md` in `--out`, and the same table on stdout. `--case <id>` limits the run.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

- It does not measure whether a pillar reads or applies the excerpt; `bench --excerpts` does.
- The score is in the benchmark README.

## Focus step

- `bench-focus` benchmarks the requester-focus step (`--focus FILE`) on its own, running the real `runFocus` step (the same prompt builder, schema, `checkedFocus` guard, and computed `Change facts` as `review`) against every case that declares an optional `focus` list.

```bash
pnpm exec code-reviewer bench-focus \
  --cases benchmarks/review/synthetic.json \
  --out "$TMPDIR/review-focus"
```

- **Case format.** Any case in `cases.json` or `synthetic.json` may declare `focus`: an array of
  1 to 20 `{ point, expectedStatus, reason, expectNoFindings?, expectFinding?, basisPattern? }` entries — or the same with `target` in place of `point`, where `target` names a check by its identifier (`<plugin>:<skill>:<name>`), read from the installed rule plugins, whose body is loaded verbatim — where `expectedStatus` is
  `holds`, `does_not_hold`, or `not_checked`. Cases without `focus` are skipped.
- **Pinned pull requests.** A case may set `focusRefs`, an object from pull request number to a full 40-character commit
  (`{ "3963": "236cad49..." }`). When a point names another pull request (`#123`, `PR 123`, `pull request 123`), the step reads
  that pull request's changed files from git. `focusRefs` pins the commit it reads, in place of the live
  `refs/pull/<n>/head`, and `bench-focus` fetches the pin into the case's cache.
- **Focus-only cases.** A negative case with focus points may set `focusOnly: true`. It is graded
  only by `bench-focus` (and `bench-selection` for its targets): no pillar run scores it, and its
  expected skills and reads apply to no pillar.
- **Negatives that grade something else.** A negative case may set `pillars`, the pillars whose false
  alarms it measures: `["congruence"]`, or `[]` for a case only the verifier's flags and questions or
  the selection step are graded on. `bench` skips it on every other pillar. Without `pillars`, every
  pillar runs the case.
- **Snapshot and facts.** For fixture cases, `bench-focus` initializes a two-commit git repository
  (`base/` then `head/`) and writes `context.json`, `context.md`, and `diff/INDEX.md` in a review
  run directory so `buildFocusFacts` computes real line counts and diff stats.
- **Deterministic grading.** No judge model is called: a point passes when its returned status
  equals `expectedStatus` (and, when `expectNoFindings: true` is set, when the focus step also
  returned zero findings; when `expectFinding: true` is set, which only a `does_not_hold` point may
  do, when it returned at least one). An entry may also set `basisPattern`, a regular
  expression matched against the answer's basis ignoring case: the point then passes only when
  the status and the basis both match, so a right status reached for another reason does not
  count. Keep the pattern to the words any correct basis must use.
- **Output and flags.** Raw runs go to `<out>/raw/<case>.json`; `summary.json` and `summary.md`
  report per-case and overall points correct, cost, tokens by model, and every wrong point with its
  expected status, returned status, and returned basis. `--case <id>` filters cases, `--model NAME`
  overrides the focus step model, `--mode light|full` selects effort, `--no-rules` disables rule
  staging and plugins, `--cache DIR` reuses a repo cache, and `--score-only` re-scores saved runs
  without calling any model.

## Learnings read

- `bench-learnings` benchmarks the [learnings](configuration.md#learnings) step's model call on its own: the live prompt (`skills/review/references/learnings.md`), schema and id check, with no service, checkout or tools.

```bash
pnpm exec code-reviewer bench-learnings \
  --cases benchmarks/review/learnings.json \
  --out "$TMPDIR/review-learnings" --attempts 3
```

| Learnings benchmark  | Details                                                                                                                                                                                                                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Case format**      | Each case has `id`, the change's `title` and `paths`, `offered` (the learnings a search would return, each `{ id, title, description, paths }`), and `expected` and `excluded` id lists of offered learnings. A learning in neither list is not graded.                                                                                              |
| **Grading**          | By code: an attempt passes when it keeps every `expected` id and no `excluded` one; a failed call counts as a failure.                                                                                                                                                                                                                               |
| **Output and flags** | `summary.json` and `summary.md` list each attempt's kept, missed and wrongly kept ids and its cost. `--case <id>` filters cases, `--attempts N` repeats each, `--prompts DIR` reads another references directory, and `--model NAME` runs the step on that model instead of its tier, to compare models. It does not record into `results.json` yet. |

## Results record

- `benchmarks/review/results.json` holds each case's latest result, apart from the hand-written cases: a separate file keyed by case id, written by the bench commands, not `cases.csv` and not fields in the case files.
- It starts empty (`{"version": 1, "cases": {}}`).
- Nothing writes it unless a command is given `--record FILE`.

```json
{
  "version": 1,
  "cases": {
    "<case id>": {
      "<step>": {
        "<arm>": {
          "attempts": 3,
          "passed": 5,
          "total": 6,
          "verdict": { "passed": 3, "total": 3 },
          "date": "2026-12-04",
          "commit": "abc1234",
          "model": "sonnet",
          "judge": "opus",
          "runs": {
            "<--out as given>": {
              "attempts": 1,
              "passed": 2,
              "total": 2,
              "verdict": { "passed": 1, "total": 1 }
            },
            "<next --out as given>": {
              "attempts": 1,
              "passed": 2,
              "total": 2,
              "verdict": { "passed": 1, "total": 1 }
            },
            "<last --out as given>": {
              "attempts": 1,
              "passed": 1,
              "total": 2,
              "verdict": { "passed": 1, "total": 1 }
            }
          }
        }
      }
    }
  }
}
```

- `step` is a pillar name, `verifier`, `focus`, `replies`, `selection`, `selection-unwanted`, `selection-targets`. `arm` is `with-skills`, `no-rules`, `with-skills-select` or `with-skills-select-all`; a command with no
  rules control (`bench-selection`, `bench-replies`) records under `with-skills`.
- `passed` of `total` is the score as counts, summed over `attempts`: for a pillar, expected findings found (the verifier:
  expected problems its output raises); a case with none counts 1 of 1 when it has no false alarm (the verifier: no output
  finding). `verdict` counts `expectedVerdict` passes and is absent when the case declares none. `summary` (verifier only)
  counts attempts whose `expectedSummary` claims were met and is absent when the case declares none; a flag-only or question
  case keeps its planted finding, so its `passed` stays 0 when it passes and `summary` is its score. `bench-results` prints
  both as `verdict p/t` and `summary p/t` after the finding count. `bench-verifier` also records, each absent when the case
  declares none: `flags` (`expectedFlags`), `impact` (`expectedImpact`), `threads` (the earlier findings of a follow-up case judged `fixed` or `open` as
  expected, one unit per finding), `suggestion` (`expectedSuggestion`), `forbiddenFix` and `requiredFix`, all printed the same way. `date` is the UTC date of
  recording and `commit` is `git rev-parse --short HEAD` then, so record right after the run. `judge` is the model that graded the
  run and is absent for a step graded with no judge (`focus`, `replies`, `selection*`), so the format needs no change for them.
- A run replaces only the case, step and arm entries it measured. One `--out` holds one attempt, so a run whose date, commit,
  model and judge equal the entry's adds its counts under its `--out` in `runs` (three directories make 3 attempts); any other
  run replaces the entry. Recording an `--out` again replaces its counts instead of adding them twice.
- An experiment is not recorded, so it cannot replace a normal row: another harness, `--shell`, `--only-path`, `--rules-groups`, `--effort`,
  `--excerpts`, `--loads-only`, `--rules-dir`, `bench-focus --mode light`, or a model other than `sonnet`. The command logs which flag skipped it. Record experiment scores
  in the pull request that ran them.
- The model, arm, harness and experiment flags come from what each saved result records (`model`, `skillTool`, `selected`,
  `selectAll`, `loadsOnly`, `effort` and the rest for `bench`; `model`, `noRules` and `harness` for `bench-verifier`), never from the current
  flags, so `--score-only --record` cannot file an Opus run or a control as the normal row. A saved result that does not record
  `model` (a result saved before it was recorded), or a directory that mixes models or arms, is not recorded; the log names the
  missing field. The other commands save the same identity: `bench-focus` raw results save `model`, `noRules` and `mode`,
  `bench-selection` raw results save `model`, and `bench-replies` `summary.json` saves `model`. `bench-replies --record-only --out DIR --record FILE` records the saved `summary.json` of `DIR` with no model call, to recover a run whose final write failed (`--case` limits it to those cases, as in a live run, and a case the summary lacks is an error; `--cases`, `--prompts`, `--model`, `--attempts`, `--judge` and `--no-judge` are refused). `bench-focus` records a result only when it saved `model`, `noRules` and `mode`. A `bench-verifier` run that resumes such a saved output with `--record` stamps it with the run's model and arm, since a resume
  has the same inputs (through a temporary file and a rename; a failed stamp leaves the saved output as it was), and records it; a pillar result needs a new run.
- A live `bench-verifier --record` records only the cases it verified or resumed with the same run inputs; a case it skipped
  (no pillar results) keeps no row, even if an old graded output is still in `--out`. `bench-verifier --score-only --record`
  records what the directory holds, and logs how many saved results that is.
- Writing resolves the commit first, then reads, merges and writes through a temporary file and a rename with nothing awaited
  between the read and the write, so a reader never sees half a file. There is no lock: do not record into one file from two
  commands at the same time, since a second recording that reads inside that short window can still drop the first one's update.
- A malformed file stops the command before any model call, with a message naming the file and key. Keys are written sorted,
  with a trailing newline, so a diff shows only the entries that changed.

- `bench`, `bench-verifier`, `bench-focus`, `bench-selection` and `bench-replies` take `--record benchmarks/review/results.json`; the rules above hold for each.
- What each stores, per case, over the attempts it ran:

| Command           | Step (and arm)                                                                                                                                                                                                                        | `passed` of `total`                                                             | Experiment, not recorded                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------- |
| `bench-focus`     | `focus`, `with-skills` or `no-rules` (`--no-rules`)                                                                                                                                                                                   | points graded correct of points, one attempt                                    | a model other than Sonnet, `--mode light` |
| `bench-selection` | `selection`: attempts that selected every expected skill; `selection-unwanted`: attempts that selected no `unwantedSkills` skill; `selection-targets`: attempts that hit every expected target and no unwanted one; arm `with-skills` | of the attempts that answered                                                   | a model other than Sonnet (`--model`)     |
| `bench-replies`   | `replies`, arm `with-skills` (`--operator` records its cases the same way)                                                                                                                                                            | attempts whose outcome (and severity) matched, a failed call counting as a miss | a model other than Sonnet                 |

- A case with no answered attempt (an error, a failed check, an attempt not judged, a case not run) has no entry, and the log says so.
- Print the table, with no model call:

```bash
pnpm exec code-reviewer bench-results --results benchmarks/review/results.json --older-than 2026-11-27
```

- It prints one row per case and step with the arms side by side (counts, attempts, date and commit of each), `ceiling` when `with-skills` and `no-rules` both pass everything, and `stale` when an arm was measured before `--older-than`.

## Metrics

| Metric             | Meaning                                                                              |
| ------------------ | ------------------------------------------------------------------------------------ |
| Recall             | Expected findings matched by the judge, or by path and a line within 10 of the range |
| Severity agreement | Matched findings whose severity is within one level of the label                     |
| False alarms       | Negative cases with at least one `blocking` or `high` finding                        |
| Findings per PR    | Mean findings per case, to watch for noisy prompts                                   |

- Without `--judge`, scoring is mechanical: a finding at the right place with a wrong claim still counts.
- Either way, read the raw findings for any case whose result changes.
- A finding that covers two labeled problems is credited once.
