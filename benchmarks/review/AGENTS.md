# Benchmark rules

- Load `ratchet-workflows:evals` before changing a case, a fixture, a grader, or these documents.
- Run one case with `pnpm exec code-reviewer bench --cases <file> --prompts skills/review/references/pillars --pillar <p> --case <id> --out <dir>`; `bench` needs `--prompts` unless `--score-only`.
  Use `--model sonnet --judge opus`: the judge must be a different model from the reviewer.
- Measure on Sonnet: a benchmark's reviewer or verifier runs on Sonnet (the `bench` and `bench-verifier` defaults), for cost and as the minimum a prompt must meet, even where live full reviews run a larger model. Another model is an experiment: label its rows and say why.
- Measure a pillar on another harness with `bench ... --harness codex --model <id> --reads-outside-checkout`; only the pillar agent moves, and its rows are not comparable with Claude rows.
- Measure the verifier on another harness with `bench-verifier ... --harness codex --model <id> --reads-outside-checkout`; only the verifier step moves (the judge and checker stay on Claude), and its rows are labeled and not comparable with Claude rows.
- `bench ... --shell "git grep"` (repeatable, Claude only) grants the pillar agent extra shell prefixes as an experiment; rows are labeled and not comparable with normal rows.
- `bench ... --only-path src/a.ts` (repeatable) shows the pillar agent only the part of the diff that touches those paths, as an experiment; rows are labeled and not comparable with normal rows.
- `bench ... --select --rules-groups source|plugin|haiku|skill` runs the `rules` pillar once per group of the selected skills and merges the groups into one result, as an experiment; rows are labeled and not comparable with normal rows.
- Test whether recall is an effort problem with `bench ... --effort high` (low, medium, high or xhigh; never `max`); its rows are not comparable with normal rows.
- Run the coverage pass on a case's `coverageFiles` (the unopened changed paths handed to the step; a fixture or a mined case; more than `FILES_PER_SUBAGENT` files are split as the live step does, up to the limit in `docs/benchmarks.md`, "The coverage pass") with `pnpm exec code-reviewer bench --cases benchmarks/review/synthetic.json --prompts skills/review/references/pillars --pillar coverage --case <id> --out <dir> --model sonnet --judge opus`.
  It builds the step's prompt, files block, capabilities, schema and turn cap from the live code (`coveragePillarText`,
  `COVERAGE_MAX_TURNS`), so `--max-turns` is ignored; a case without `coverageFiles` is skipped with a note, and none at
  all is a usage error. The pass switched off finds nothing by construction, so the control is `--pillar correctness` on the
  same case: it reads the whole diff and is graded on the same expected finding, and `expectedReads` shows whether it opened
  the file (for a coverage run a read of the file's patch counts). It is not recorded (`--record` skips it); a correctness run over the whole of `synthetic.json` also runs these cases.
- Record which skills any pillar loads on a case with `bench ... --pillar <p> --case <id> --loads-only` (add `--select`
  for the forced arm); it skips the judge and reports no recall.
- Run the skill-selection eval with `pnpm exec code-reviewer bench-selection --cases <file>... --out <dir>`; it costs one Sonnet call per attempt (about $0.01 to $0.07), the model live reviews select on; `--model <name>` runs another, as a labeled experiment, and a case tagged `expectedSkills` is in it.
- Check the shared context with `pnpm exec code-reviewer bench-context --cases <file>... --history <file>... --out <dir>`;
  it makes no model call and costs nothing. Give a tagged case `expectedRules` (a verbatim substring of the
  installed skill's rule line) and re-run it after a skill update or a change under `src/review/context/`.
- Run the requester-focus eval with `pnpm exec code-reviewer bench-focus --cases <file>... --out <dir>`
  (add `--case <id>` for one case, `--score-only` to re-score saved runs); it runs `runFocus` on
  every case declaring `focus` points and grades statuses deterministically without a judge model.
- Run the reply-only re-assessment eval with `pnpm exec code-reviewer bench-replies --cases benchmarks/review/replies.json --out <dir> --model sonnet --attempts 3`
  (add `--case <id>`); it makes one call per attempt (about $0.002 to $0.03) and grades the outcome deterministically, no judge; `--record-only --out <dir> --record <file>` records a finished run's saved `summary.json` with no call (`--case` limits it). Each case has `expected` (`settled`, `downgraded` with `expectedSeverity`, or `open`).
- Run the operator-facing replies eval with `pnpm exec code-reviewer bench-replies --operator --cases benchmarks/review/replies-operator.json --out <dir> --model sonnet --attempts 3` (add `--case <id>`, `--record`, `--record-only`); it gives the model Step 2 of `skills/review-loop/SKILL.md` verbatim and one simulated `wait` line per case, with no tools, and grades by code what it tells the human: nothing (`silent`) or every `mustMention` and no `mustNotMention` (`say`); a phrase a clause negates (`no`, `not`, `never`, `without`, `n't` within four words) is not mentioned, and a `wrongReplies` entry (right words, wrong meaning) must fail the grader. It costs one call per attempt (about $0.002 to $0.04). A change to Step 2's reply paragraph re-runs it.
- Run the learnings read eval with `pnpm exec code-reviewer bench-learnings --cases benchmarks/review/learnings.json --out <dir> --attempts 3`
  (add `--case <id>`, and `--model haiku` and `--model sonnet` in two `--out`s to compare tiers); it makes one call per
  attempt with no tools and grades by code: every `expected` id kept and no `excluded` one. A case's `offered` stands in
  for the search, so a case names only learnings a search for its `paths` could return. It has no `--record` yet. Add
  its scores to `benchmarks/review/README.md`.
- Pilot a new case with one attempt. Before quoting a number, run 3 attempts with `--select` (what
  `review` does: Haiku picks the skills, and only the `rules` pillar is told to load them; `--select-all-pillars` forces
  them on every pillar for comparison) and 3 with `--no-rules` in the same session, then score
  with `--score-only --baseline <control dir>`. Run without either flag (every skill offered, none
  named) only to separate a selection failure from a reviewer miss.
- For follow-up cases, copy `benchmarks/review/planted-findings/` to a fresh scratch directory. An empty directory would omit the design findings for `followup-cheap-design` and `followup-costly-design`. Run `pnpm exec code-reviewer bench-verifier --cases benchmarks/review/followups.json --findings-from <scratch copy> --prompts skills/review/references --out <dir> --model sonnet --judge opus --no-rules`. A case's `followUp` (fixture cases only) gives the earlier review, the findings still open as threads with `expect` (`fixed` or `open`), and optional held evidence; the fixture's `reviewed/` tree is diffed against `head/` to make the since-diff. The earlier-review and `fixedThreadIds` text comes from the builders `review` uses, so edit those, not the bench. A change to a pillar or verifier prompt that touches follow-up behavior re-runs these cases.
- Run the follow-up rounds cases (`rounds.json`) in two arms, one `--out` each and one attempt per case, with `cp -r benchmarks/review/planted-findings "$TMPDIR/rounds-findings"` first: `pnpm exec code-reviewer bench-verifier --cases benchmarks/review/rounds.json --findings-from "$TMPDIR/rounds-findings" --prompts skills/review/references --out <dir> --model sonnet --judge opus --no-rules --follow-up-rounds 0` is the control and `--follow-up-rounds 1` runs the live loop (add `--case <id>` to run some). The outcome is the grade: a case's `roundsCheck` states `outcome` (the first planted finding) or `outcomes` (`[{ finding: <index>, outcome }]`, one per planted finding), each `kept` or `dropped`. Asking is graded only where the check writes `asks` (and `paths`); left out, it is observed and reported, never graded. `followUp` and `followups.json` mean follow-up reviews, not these rounds.
- A case's `expectedFriction` (`"none"`, or `{ pillar, kinds }`) grades the `friction` a `bench` run reported, by code: `none` needs an empty list on every pillar the case applies to, and `{ pillar, kinds }` needs at least one of the kinds from that pillar. `bench` prints it as the `Friction:` lines of `summary.md`; the raw result keeps `friction` only when the run reported some. Fixtures must make the friction real (a staged rule source that contradicts another), never ask for it in the prompt.
- A case's `forbiddenFixText` (literal strings) fails an attempt when a final finding's `fix` or `suggestion` contains one; `bench-verifier` reports it as "Fixes with no forbidden text". One `--out` holds one attempt, so run the case once per directory for 3 attempts.
- A case's `requiredFixText` (literal strings, any one) fails an attempt when no final finding's `fix`, `suggestion` or `prevent` contains one, case-insensitively; `bench-verifier` reports it as "Fixes with the required text".
- A case's `expectedFlags` (`{ raised: [...], absent: [...] }`, flag kinds) is graded by code on the verifier output's parsed `flags` array and reported by `bench-verifier` as "Flags as expected". Use it for whether a flag was raised, never the `expectedSummary` judge, which can credit prose that mentions a flag the array lacks; keep `expectedSummary` for what the prose says.
- A case's `expectedSuggestion` (`{ "text": "<replacement>", "path", "line", "startLine"? }` or `"none"`) grades the final findings' `suggestion` by code, text and location (the finding must sit on that path and lines); `bench-verifier` reports it as "Suggestions as expected". Plant the finding without a `suggestion`, and give the `"none"` twin a fix with no one-line replacement (a new file), not one the verifier can move the comment to.
- Run the since-diff cases (`since.json`, pillar bench) with `pnpm exec code-reviewer bench --cases benchmarks/review/since.json --prompts skills/review/references/pillars --pillar correctness --out <dir> --model sonnet --judge opus --no-rules --jobs 4`, one `--out` per attempt. A `followUp` with `rewritten: true` is a push after rewritten history (`reviewed/` is the earlier own change on the new base; `base/` is the old base). The control is the same cases with `followUp` removed: it re-raises the defects in the untouched files.
- A case's `requiredFinding` (`{ "severity"?, "bodyPrefix"?, "pillar"? }`) fails an attempt unless the final finding credited to the case's expected claim has that severity and a body starting with that text (in `bench`, name the `pillar` of the claim when the case expects findings from more than one; other pillars' runs are not graded on it); its `forbiddenPaths` (repo-relative paths) fail it when any final finding, at any severity, is on one. Both are graded by code, in `bench` and `bench-verifier`, and reported as "Findings as claimed". State them when a case's `reason` makes the claim; a claim a check does not grade makes the recorded score overstate the case.
- A case's `expectedSummary` (`{ must: [...], mustNot: [...] }`, plain-language statements) is judged by the `--judge` model on the verifier output's `summary`, `flags` and `questions` (one extra call per attempt, only for a case that declares it): every `must` has to be stated in substance and no `mustNot` may be claimed; `bench-verifier` reports it as "Summary claims met", apart from recall. Use it for what the prose must say or avoid, never for what a finding or a fix contains.
- To feed the verifier a finding no pillar run produced, write it as `planted-findings/raw/<pillar>/<case id>.json` (`{ "findings": [...] }`). Run `bench-verifier --findings-from` on a scratch copy of that directory: the command clones the snapshot cache into it.
- Do not run the whole of `cases.json` or `revisions.json` unless the owner asks: large cases cost dollars per run.
- A case's `expectedVerdict` (`Approve`, `Request Changes` or `Comment`, or an array of them) states the verdict a person would reach; `bench` and `bench-verifier` derive the verdict with `deriveVerdict` and report "Verdict as expected" apart from recall. Give it only where a person judged the verdict.
- Give a mined case `body` (the description as it read at `headSha`) whenever the description was edited after that head; a later edit can state the fix.
- Name in `expectedReads` (repo-relative paths) a file a good review must open; the raw result's `reads` and `searches` show what the run opened and searched for, and the count is reported apart from recall.
- Give every positive case `expectedSkills` with full `plugin:skill` names when a shared rule
  skill states its rule. Do not write a case for a rule no skill states.
- `unwantedSkills` (full `plugin:skill` names, scored only by `bench-selection`) lists skills the selection
  should leave out. Label conservatively and only on fixture cases: list a skill only when nothing in the
  changed files falls under what its installed description governs. Process skills (`implementing-changes`,
  `pr-description`, `git-commit-checklist`, `planning`, `technical-writing`), `documentation` when no doc or
  comment changes, and a domain skill for a technology absent from the diff (SQL, React, workflows, ...)
  qualify. When in doubt leave it out. Never list an expected skill. Note in the pull request which plugin
  versions the labels were read against. Re-read the descriptions when those plugins update.
- A fixture case quotes the rule sentence from the installed skill in its `reason`. A mined case
  keeps its original claim and only names the skill: its tag is a judgment about which skill covers
  a real finding, so say in its `reason` when a tag is a loose fit. A mined positive case that no
  installed rule backs stays in the suite with that note; do not drop it for lacking a rule.
- Keep a fixture case only if the no-rules control misses it. Replace a case the control catches.
- Fixtures are synthetic. Never copy code from a private repository into a fixture.
- A mined case snapshots a real pull request. Do not rewrite its expected claim to fit a skill.
- A change to a case, fixture, grader, pillar prompt, or bench prompt updates `README.md`
  in the same change, with or without a run.
- A prompt change that alters what the reviewer does (any step: pillar, verifier, focus, replies or
  selection) adds a case the earlier prompt fails (positive or negative), or the pull request
  explains why no case can show it, naming the unit test that covers it if one does.
- Raw results stay out of the repository. Update the scores in `benchmarks/review/README.md` before deleting them.
- After a run you quote, record it with `bench ... --record benchmarks/review/results.json` (also `bench-verifier`, `bench-focus`, `bench-selection` and `bench-replies`); `results.json` is machine-written, never edit it by hand. Experiment runs are skipped. Print it with `pnpm exec code-reviewer bench-results --results benchmarks/review/results.json --older-than <date>`. Existing README prose rows stay until their case is re-measured.
