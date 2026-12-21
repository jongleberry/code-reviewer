# Configuration

- [`consumes`](#consumes) · [`evidence`](#evidence) · [`analysis`](#analysis) · [`references`](#references)
- [`answers`](#answers) · [`coverage`](#coverage) · [`followUps`](#followups) · [`requestFocus`](#requestfocus)
- [`learnings`](#learnings) · [`trustRepoConfig`](#trustrepoconfig) · [`rulePlugins`](#ruleplugins) · [`plan`](#plan)
- [`pillars`](#pillars) · [`targets`](#targets) · [`models`](#models) · [`limits`](#limits)
- [`labels` and `checkRun`](#labels-and-checkrun)

- Every key has a default.
- Repository config is optional.

| Keys                                                                                                                                                                                                           | Precedence                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| [`limits`](#limits)                                                                                                                                                                                            | Resolve each key separately across machine layers |
| `labels`                                                                                                                                                                                                       | Merge by label name                               |
| `checkRun`, `consumes`, `evidence`, `analysis`, `references`, `rulePlugins`, `trustRepoConfig`, `pillars`, `targets`, `plan`, `models`, `answers`, `coverage`, `followUps`, `requestFocus`, `learnings`, `run` | Highest layer setting each top-level key wins     |

Layers from highest to lowest:

1. Machine config: files in `$CODE_REVIEWER_CONFIG_DIR`, else
   `${XDG_CONFIG_HOME:-$HOME/.config}/code-reviewer/repos`. `<owner>/<name>.yaml` holds one
   repository's settings and `<owner>.yaml` (beside the `<owner>/` directory) the settings its
   repositories share; the repository file beats the owner file.
2. `.code-reviewer.yaml` at the root of the reviewed repository, in the format of a repository
   file. It is read from the repository's default branch, never from the pull request, so a pull
   request cannot change its own settings. `prepare` reads it from the clone's `origin/HEAD`, or
   through the GitHub API without a clone; the other commands read it through the API once per
   repository they act on. A missing file is no config; any other read failure is a problem.
3. Built-in defaults.

- A problem in any of these files, in any key, for the repository or its owner stops `run`, `review`, `claim`, `abort`, `skip`, `prepare`, `post` and `context` before any work, with `settings invalid:` and a message naming the file and key; nothing is claimed, posted or sent to a model.
- The reviewed repository's own file counts, as it stands on its default branch.
- `settings` and `doctor` print the problems and do not fail.
- Every config file is YAML or JSON, chosen by the name's ending: `.yaml` and `.yml` are YAML; `.json` and `.jsonc` are JSON with comments and trailing commas allowed (JSONC).
- The same names apply to every config file: `<owner>.yaml`, `<owner>/<name>.yml`, `.code-reviewer.jsonc`, and the App's `app.yaml` (see [authentication](authentication.md)).
- The examples below are YAML; each setting reads the same in JSON.
- A config kept in two files, in any two of the endings (`acme.json` and `acme.yaml`, or `acme.yml` and `acme.yaml`), is a problem that names both; neither is used.
- Through the GitHub API the root is listed once and only the file found is fetched, so a repository without one costs a single request and a duplicate is still seen.
- A file that does not parse, or whose top level is not an object (a mapping, in YAML), is a problem naming that file, with the line for YAML.
- An empty file does not parse as JSON and is not a mapping in YAML, so it is a problem too; `{}` is the explicit empty config.
- Problems fail `run` before it claims anything, and `settings` prints them.
- YAML is read as plain data only: the YAML 1.2 core schema, so unquoted `yes`, `no` and dates are strings, and a value of the wrong type is rejected as in JSON (quote a label or repository name that could read as a number).
- A file may hold one document.
- Duplicate keys, tags (`!!str`, `!custom`), aliases and anchors (`&a`, `*a`) are errors, and `<<` is an ordinary key, not a merge.

```yaml
# <owner>.yaml
labels:
  requested: review-me
```

- `code-reviewer settings --repo owner/name` prints the resolved values and the layer each came from.
- An owner-wide `queue` or `settings --owner` reads machine configs only, since a repository's own file is read when the repository is named.

## `run`

- The machine-only `run.hold` list defaults to `[]`. Finished reviews post and report matching reasons in `attention`.
- Set `run: { hold: [flagged] }` to wait for a person when the verifier raises a flag with action `hold`. See [Hold rules](run.md#hold-rules) for all four options.
- An explicit `run.hold: []` in the machine's repository file clears the owner's list.
- For one release, the reviewer ignores the former switches in `run.rules` and `not-app-identity` and lists them in `problems`. Unknown names still fail validation.

## `consumes`

```yaml
consumes:
  - repo: acme/api
    via: HTTP API
    paths: [src/routes/**]
```

- `consumes`: repositories this one depends on without a package import. `repo` is `owner/name`.
  `via` (optional) says how in a few words. `paths` (optional) are globs in the consumed
  repository that this one depends on; without it, any change there counts.

- Only the consumer's config declares the link.
- `prepare` uses it in both directions, for repositories cloned under the clone root (matched by their `origin` URL, or by directory name without one):
- A pull request in the consumer stages the consumed repository's instructions, skills, and code
  location as a dependency.
- A pull request in the consumed repository that touches `paths` stages the consumer under
  "Consumers" in `rules/INDEX.md`, for the blast-radius pillar. Only machine configs are
  searched for consumers, because a consumer's own file is read when its pull request is reviewed.

- An unknown key in the reviewed repository's own file or in its machine files (the owner's and the repository's own) stops the commands that start a review or act on its labels, and the error ends with a hint naming the running build and, when `~/.claude/plugins/installed_plugins.json` is readable and differs, the installed one: a long-running session keeps the build it started with, which may predate the key.
- Update the CLI with `pnpm add -g @jongleberry/code-reviewer`, then restart the session.
- For the other repositories the review reads through `consumes`, a malformed file, an unknown key, or a configured repository with no clone is listed under "Missing" in `rules/INDEX.md` and in `prepare`'s output; none of them stops the review.

## `evidence`

- Evidence sources let a review check findings against real data, such as production logs, instead of guessing.
- They are machine-only unless [`trustRepoConfig`](#trustrepoconfig) is on: `evidence` in a repository's own `.code-reviewer` file is otherwise ignored with a problem, because that file is controlled by whoever can push to the default branch and a source grants command access and credentials.
- A repository file's list replaces its owner file's list whole; `[]` switches evidence off for that repository.

```yaml
evidence:
  - name: aws
    description: Production logs and metrics.
    guide: { repo: acme/infra, path: docs/production-data.md }
    commands: [aws logs filter-log-events, aws logs start-query]
    env: { AWS_PROFILE: readonly }
```

| Evidence key       | Requirements                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`             | a simple identifier, unique in the list.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `description`      | one line on what the source can answer; the run uses it to skip sources that cannot bear on a change.                                                                                                                                                                                                                                                                                                                                                         |
| `guide`            | how to query the source. `{ "repo", "path" }` is read from that repository's clone under the clone root at its remote default branch (never the working tree, never a pull request); `{ "file" }` is a path on this machine, `~/` allowed.                                                                                                                                                                                                                    |
| `commands`         | Lists read-only command prefixes of at least two words. Claude grants each as `Bash(<prefix>:*)` in addition to its built-in read-only commands. Codex runs offline in its read-only sandbox and cannot enforce prefixes. Use Claude for remote sources.                                                                                                                                                                                                      |
| `paths` (optional) | repository paths the source's results are a function of, each a file or a directory with a trailing `/`, relative to the repository root and without `.` or `..`. A bad value is a problem and drops the source, like the other fields. Declare it only when the result depends on those files and on nothing else: a source that reads production data or logs changes regardless of the diff, so it must leave `paths` out. Undeclared is the safe default. |
| `env` (optional)   | variables set for the run. Values are never printed, logged, or put in a prompt, report, or `settings` output; only names are. If any source sets an environment variable, the entire evidence run requires a candidate that enforces command prefixes. Codex is skipped before launch. Include a Claude candidate for these sources.                                                                                                                         |

- After the verifier, one extra headless Sonnet run gets the verified findings, the sources, their guides, and `Read`, `Grep`, `Glob` and the allowed commands.
- It writes `evidence.json` and an Evidence section in `report.md`, and appends one `Evidence (...)` line to a supported or contradicted finding in `review.json`.
- It never drops a finding or changes a severity or the verdict, its cost is in the cost tables, and a failed run or blocked source is reported while the review goes on.
- A source is `checked` only with the commands it ran.
- An empty result is evidence of absence only if a control query (the same query loosened so it must return something, such as a known-present value or a wider window) returns something; when the control is empty too, the run reports the evidence as inconclusive (effect `none`: `report.md` keeps the note, and no Evidence line is added to the finding).
- Evidence is not part of `bench`.
- Each source in `evidence.json` also records the head it was checked against and a `scope`: what it covers, so a later review can tell whether new commits touched it.
- The commands are the model's choice, so the scope of a source is `unknown` unless its `paths` are declared, in which case it is those paths; unknown never counts as still valid.
- The pure `evidenceHolds` (`src/review/run/evidence-scope.mts`) answers `holds`, `stale` or `unknown` from a saved item and the paths changed since its head (`pathsChangedBetween` reads them with local `git diff`); a follow-up uses it to [offer earlier evidence](review.md#follow-ups-build-on-this-machines-last-review).
- An `evidence.json` saved before these fields existed has neither and is treated as unknown.

## `analysis`

- Read-only code-analysis commands the pillars and the verifier may run in the checkout.
- Machine-only even with [`trustRepoConfig`](#trustrepoconfig). A repository file's list replaces its owner file's list whole.
- See [Code analysis tools](analysis.md) for the shape, the prompt section and a `no-mistakes` example.

## `references`

- References let a review check the code against external documentation, such as AWS API parameter names, limits, IAM actions, CLI flags and config keys.
- They are machine-only unless `trustRepoConfig` is on, like `evidence`: `references` in a repository's own `.code-reviewer` file is otherwise ignored with a problem, because it grants network access while the run holds private code.
- A repository file's list replaces its owner file's list whole; `[]` switches references off for that repository.

```json
{
  "references": [
    {
      "name": "aws",
      "description": "AWS service documentation",
      "domains": ["docs.aws.amazon.com"]
    }
  ]
}
```

| Reference key | Details                                                                                                                                                                                                                                                                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | a simple identifier, unique in the list.                                                                                                                                                                                                                                                                                                                                |
| `description` | one line on what the site documents.                                                                                                                                                                                                                                                                                                                                    |
| `domains`     | at least one lowercase hostname, no scheme, port, path, wildcard or bare top-level domain. A host matches exactly; its subdomains are not included. Claude Code also lets the fetch tool reach a built-in set of public documentation hosts (for example `docs.python.org` and `developer.mozilla.org`) without a rule, so the list bounds every other host, not those. |

- On Claude with references configured, the correctness pillar and the verifier get the `WebFetch` tool with one `WebFetch(domain:<host>)` allow rule per domain under `dontAsk`, no `WebSearch`, and a References block in their prompt with the rules in [`skills/review/references/web-references.md`](../skills/review/references/web-references.md).
- The other pillars are unchanged.
- These runs, like runs with a shell, pass `--setting-sources ''` so no user setting can widen the allow-list.
- With no references every prompt and flag is unchanged.
- Codex runs offline. Enabling the network also exposes host Unix sockets such as Docker’s, even on a trusted author’s PR.
- Codex never gets web access: `webAccess` (or `+web` in `--model`) and `webAccessBots` are refused with an error naming the key, because Codex cannot isolate host Unix sockets. For steps with web references, Codex runs offline without optional references.
- Grok and Codex without the opt-in omit optional web references and record `webOmitted: true`.
- `claude` and `agy` confine the hosts.
- Put a `claude` or `agy` candidate first for the correctness pillar and the verifier when they must check the references; see [`models`](#models).
- `bench` does not use references.
- `code-reviewer settings` lists the configured names and domains.

## `answers`

- Lets the verifier reply, in the thread, to another reviewer's open note it finds invalid, linking the rule skill it relies on ([Answering other reviewers](review.md#answering-other-reviewers)).

```yaml
answers:
  enabled: true
```

- It is off until configured and machine-only: a repository's own file cannot turn it on.
- A value that is not an object with a boolean `enabled` is a configuration problem and stops the command, naming the file and key.
- `code-reviewer settings` prints the resolved value and its layer.

## `coverage`

- The [coverage pass](review.md#coverage-pass) of a full review: when no pillar opened a changed source file, fresh subagents read those files.
- It is on by default; a machine config can switch it off or lower the cap.

```yaml
coverage:
  enabled: true # default; false switches the pass off
  maxSubagents: 3 # default; an integer from 1 to 6
```

- Both keys are optional, each resolves from the highest machine layer that sets it, and the key is machine-only: a repository's own file cannot switch it off or raise the cap (it is ignored with a problem).
- A value that is not an object, a non-boolean `enabled`, a `maxSubagents` outside 1 to 6, or an unknown key is a configuration problem and stops the command, naming the file and key.
- `code-reviewer settings` prints the resolved values and their layer.
- The pass runs on the `coverage` step of [`models`](#models) (default `medium`), and its cost counts toward `limits.maxCostUsd`.

## `completion`

- The [completion pass](review.md#completion-pass): when a pillar was cut off (an input too large, a timeout, or its own report that it did not review everything), fresh runs of that pillar read the files it missed.
- It is on by default.

```yaml
completion:
  maxSubagents: 3 # default; an integer from 0 to 6, 0 switches the pass off
```

- `maxSubagents` is the most runs one review starts, across all pillars, enforced in code. The pass runs only on a review that was cut off.
- It resolves from the highest machine layer that sets it, and the key is machine-only: a repository's own file cannot raise it (it is ignored with a problem).
- A value that is not an object, a `maxSubagents` outside 0 to 6, or an unknown key is a configuration problem and stops the command, naming the file and key.
- `code-reviewer settings` prints the resolved value and its layer.
- Each run uses its pillar's step in [`models`](#models), and its cost counts toward `limits.maxCostUsd`.

## `followUps`

- The [follow-up rounds](review.md#follow-up-rounds-from-the-verifier) of a full review: the verifier may send up to 3 questions per round to fresh subagents and is then called again with their answers.
- It is on by default, for one round.

```yaml
followUps:
  rounds: 1 # default; an integer from 0 to 3, 0 switches the rounds off
```

- `rounds` is the number of rounds after the verifier's first call, enforced in code; what the last round leaves unsettled becomes a question to the author.
- It resolves from the highest machine layer that sets it, and the key is machine-only: a repository's own file cannot raise it (it is ignored with a problem).
- A value that is not an object, a `rounds` outside 0 to 3, or an unknown key is a configuration problem and stops the command, naming the file and key.
- `code-reviewer settings` prints the resolved value and its layer.
- The subagents run on the `followUp` step of [`models`](#models) (default `medium`), and their cost and the extra verifier calls count toward `limits.maxCostUsd`.

## `requestFocus`

- Lets `run` read the requester's explicit check list from the review request and check it as [requester focus](review.md#points-read-from-the-request) points.

```yaml
requestFocus:
  enabled: true
```

- It is off until configured and machine-only: a repository's own file cannot turn it on.
- A value that is not an object with a boolean `enabled` is a configuration problem and stops the command, naming the file and key.
- `code-reviewer settings` prints the resolved value and its layer.
- It adds one model step only for a request that carries a list.

## `learnings`

- Reads the notes an agent saved about the repository in an [agent-learnings](https://github.com/jongleberry/agent-learnings) service, gives the verifier those that apply to the change, and saves the verifier's proposals back. One setting does both: there is no separate switch for saving.

```yaml
learnings:
  url: https://learnings.example.com # https://, or http:// to 127.0.0.1 or localhost
  tokenEnv: AGENT_LEARNINGS_TOKEN # default; the variable that holds the bearer token
```

- It is off until configured and machine-only: a repository's own file cannot turn it on.
- The token is never in a config file.
- A value that is not an object, a `url` that is not `https://` (plain `http://` only to the loopback host), a `tokenEnv` that is not a variable name, or an unknown key (a leftover `write` is one) is a configuration problem and stops the command, naming the file and key; so does a configured service whose token variable is unset or empty.
- `code-reviewer settings` prints the resolved value and its layer, never the token.
- Beside the pillars, the review sends the service the repository name and the changed paths, never the diff or the title, and reads the learnings of the default branch saved for those paths and their folders, searched with `countUsage: false`.
- One call on the `learnings` step of [`models`](#models) (default `small`, which matched `medium` on the [read benchmark](../benchmarks/review/README.md)), requesting no tools, keeps the ones that apply.
- Only those are read in full, so the service counts a use only for a learning a review read.
- The candidates searched, the learnings kept and each one's length are bounded; the limits are in `src/learnings/client.mts` and `src/review/run/learnings-read.mts`.
- The verifier gets them as data with the rest of the context, and names in `learningUses` each learning that moved its decision on an input finding.
- A learning may lead it to drop a finding, but a `blocking` finding it drops, lowers or marks pre-existing for a learning stays at `blocking`, counted toward the verdict, and raises a `learning-dispute` flag with action `notify`, so a person settles it.
- `learnings.json` in the run directory and the report record what was offered, kept and why, and any failure; a failed read leaves the review without learnings and never stops it.
- The step's cost is in the report's cost and counts toward `limits.maxCostUsd`.
- With a service configured, the final verifier can propose a false positive with its dismissal reason, a defect the pillars missed, or a correction to a note it read.
- The reviewer checks the pull request, head commit, changed file and supporting finding or learning before saving a note.
- It records the verifier model and harness with the evidence.
- Keep rules in skills or AGENTS.md.
- Each note belongs to the pull request branch.
- Forks use the unique `refs/pull/<number>/head` ref.
- A correction names the earlier note and leaves the default branch untouched, as the [service API](https://github.com/jongleberry/agent-learnings/blob/main/docs/api.md) requires for unmerged changes.
- The default-branch read does not pick up branch notes until the [daily outcomes sweep](wait.md#daily-outcomes-sweep) settles them (see below).
- `learnings-write.json` records saved IDs, rejections and failures in proposal order.
- A note whose text matches the possible-secret check that guards posting is not sent; it is recorded as rejected with the field names, never the matched text.
- A failed write leaves the verdict unchanged.
- The sweep settles the reviewer's own notes of each pull request it reads as merged or closed, and only those: a note whose `source.pr` is the pull request and whose evidence is that pull request's commit URL (a note another agent saved on the branch is left to it).
  - Merged: the note is promoted in place (`PATCH` with `branch: null`, `source.commit` set to the merge commit, its current version and a note), so the next review reads it.
  - Closed without merging: the note is archived with a note saying the change never reached the default branch. A note is never promoted for a closed pull request.
  - The branch searched is the head ref, or `refs/pull/<number>/head` for a fork, as at save time.
  - At most 50 notes are settled per pull request per sweep, and a read is at most 50 pull requests ([outcomes](outcomes.md#read-limits)).
  - A failure (service down, no merge commit, a stale version, more notes than the bound) is a warning in the sweep, never a failure of the owner or of `wait`. The pull request is read again next sweep, like an unread one, until its notes are settled.
  - A pull request merged before this ran, or settled at its last read, is not revisited; promote its notes with the agent-journaling `promote-learnings` skill.

## `trustRepoConfig`

```yaml
trustRepoConfig: true
```

- Machine-only, default `false`: set in a machine repository file or a machine owner file (the repository file beats the owner file, so `false` there overrides a `true` in the owner file).
- A repository's own `.code-reviewer` file that sets it gets `trustRepoConfig is machine-only; ignored`.
- With it off, nothing changes: a repository's own file setting `evidence`, `references` or `rulePlugins` is ignored with a problem.
- With it on for a repository, its own file may set those three keys, validated exactly as in a machine file.
- It also unlocks `plan.generatedPaths` and `plan.smallChangeLines` (see [`plan`](#plan)).
- Nothing else: `run`, `models`, `answers`, `coverage`, `followUps` stay machine-only.
- **Turning it on means anyone who can push to that repository's default branch chooses the commands the evidence step runs on this machine, with the credentials in the source's `env`, and the domains the reviewers fetch while holding private code.** The file is still read from the default branch, never from the pull request, so a pull request cannot change it before it merges.

- Precedence follows the other layered keys: per key, the machine repository file, then the machine owner file, then the repository's own file, and the highest layer that sets the key replaces the lower lists whole.
- A machine file therefore overrides a trusted repository file, and `[]` in a machine file switches that key off.
- `code-reviewer settings --repo` shows `repository file` as the layer when a value came from there.
- `doctor` checks rule plugins from the machine files only.

## `rulePlugins`

```yaml
rulePlugins: [no-mistakes-rules, ratchet-workflows, ratchet-github, ratchet-backend, ratchet-code]
```

- The Claude Code plugins whose skills a review may use as shared rules, by plugin name (no `@marketplace`).
- Unset, the list is `no-mistakes-rules`, `ratchet-workflows`, `ratchet-github`, `ratchet-backend` and `ratchet-code`.
- A list replaces the default whole and is never appended to it, and the repository file's list replaces the owner file's.
- `[]` is valid: rules then come only from the reviewed repository's `AGENTS.md` and skills, skill selection is skipped, and every headless run enables no plugin.
- Names are letters, digits, `.`, `_` and `-`, each listed once.
- It is machine-only unless `trustRepoConfig` is on, like `evidence`: otherwise a repository's own file cannot set it, and says `rulePlugins is machine-only; ignored`.
- An enabled plugin brings its hooks, agents and commands into a headless run, and every skill description from it sits in each run's context, so the list decides what a pull request's review is allowed to load.
- Rule plugins are never installed or fetched by a review: a name, whichever file lists it, must already be installed and enabled on the machine, and a trusted repository's file can only pick among those.

- Every listed plugin must be enabled at user scope: `run` refuses, and `review` fails, naming a plugin that is not.
- `review` also fails naming a listed plugin that holds no skills.
- `code-reviewer settings` prints the names and the layer they came from.
- `bench` ignores this key and always uses the default list, so scores stay comparable across machines.

## `plan`

- Values the dispatcher plans with.
- Each is optional and the built-in behaviour is the default.

```yaml
plan:
  generatedPaths: ['**/*.pb.ts']
  authors:
    - { login: renovate, review: light }
    - { login: dependabot, review: skip }
  smallChangeLines: 200
  followUpSourceLines: 100
  sqlPaths: ['src/queries/**']
  sqlInCode: true
```

| Key                   | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | A repository's own file               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `generatedPaths`      | Globs of paths that also count as generated: their lines do not count toward the size of a change and they are not hand-written for the small-change rule.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Only when `trustRepoConfig` is on.    |
| `smallChangeLines`    | A first review of at most this many reviewable lines (default 100), is light. A non-negative integer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Only when `trustRepoConfig` is on.    |
| `followUpSourceLines` | A follow-up whose new commits change hand-written source (not tests, docs or generated files) in more than this many lines (default 100) is a full review at high effort. After a rewrite of history the lines are those the pull request's own diff changed. A non-negative integer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Only when `trustRepoConfig` is on.    |
| `sqlPaths`            | Globs of paths that count as SQL, in addition to `.sql` files and paths under `migrations/`. A pull request that changes one (outside tests and generated files) is a full review, never a light one, even if the path has a doc extension.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | May set it.                           |
| `sqlInCode`           | Default `true`. On a light review, select decides whether the change builds or alters SQL in code. When unsure it runs `ast-grep scan --config <rules> -- <changed files>` with the bundled [SQL rules](../ast-rules/sql/sgconfig.yml). It judges which matches matter and can use the diff if the tool is unavailable. SQL changes raise the review to high effort, including on follow-ups. With no rule plugins, a missing SQL decision also raises effort. Standalone `prepare` skips this check. Set `false` to disable this decision. `sqlPaths` still applies.                                                                                                                                                                                                                  | Only when `trustRepoConfig` is on.    |
| `authors`             | A list of `{ login, review }` rules. `light`: lockfile-only changes are approved without a model review, anything else gets a light review (Dependabot has this rule built in). `skip`: never reviewed. `app/` and `[bot]` are ignored and case does not matter. A rule for `dependabot` replaces the built-in one. A rule holds only while every commit of the pull request is the login's, as GitHub attributes and verifies it; any other commit gives the normal plan (see [Author rules](review.md#author-rules)). On a first review without `--effort`, a `light` rule wins over `sqlInCode` and `sqlPaths`; a follow-up with new SQL escalates whatever the rule, and `--effort` overrides it. An unsigned commit counts as someone else's, so a rule suits accounts that sign. | Machine-only; ignored with a problem. |

- Globs match repository-relative paths (`**` crosses directories).
- The lists add to the built-in ones and never replace them.
- They also add across layers: the machine repository file, the machine owner file and the repository's own file all contribute.
- `smallChangeLines` comes from the highest layer that sets it.
- A repository's own file can only make a review stricter on its own; the settings that reduce review need `trustRepoConfig` or a machine file.
- A refused or invalid value is a problem naming the file and key.
- `code-reviewer settings` prints the resolved values, with the built-in Dependabot rule listed under `authors`.
- The change-shape context section keeps the built-in thresholds.

## `pillars`

- For one release, machine and repository files may still name `security` in `pillars.disabled`, `pillars.enabled` or `pillars.extra`, or set `models.steps["pillar.security"]` or `plan.securityPaths`.
- The reviewer ignores those entries and lists each in the `run` JSON line's `problems`.
- They do not add anything to `attention`.
- Remove them before the next release.

```yaml
pillars:
  disabled: [history]
  extra:
    - name: accessibility
      when: the change touches UI components
      modes: [full]
      prompt: |
        Look for controls without an accessible name, missing keyboard handling, and focus traps.
    - name: native-review
      modes: [light, full]
      run: /code-review low
```

- `disabled` names built-in pillars to skip in every mode: `rules`, `correctness`, `design`, `blast-radius` and `history`.
- `extra` adds pillars that run like the built-in ones.
- An extra has a `name` (`[a-z][a-z0-9-]*`, not a built-in name or the reserved `focus`, `guard`, `coverage`, `follow-up` and `completion`, each used once) and exactly one of:

| Pillar key | Details                                                                                                                                                                                                                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prompt`   | the pillar's instructions, what to look for. `when` is an optional plain-language trigger. It costs no model call: the pillar's own run reads it at the top of its prompt and, when it does not apply to the change, returns no findings.                                                                   |
| `run`      | a command the harness runs as the whole prompt, such as `/code-review low`, followed by the pillar output contract. It works only on a harness that understands the command, and the result must still match the contract; a pillar that does not is reported failed. `when` cannot be combined with `run`. |

- `modes` is a non-empty subset of `light` and `full`, default `[full]`.
- An extra gets the same read-only tools as a built-in pillar except history: no shell, no web, and it cannot ask for more.
- Unlike the keys above, this one may also be set in the reviewed repository's own file.
- `disabled` and `extra` each come whole from the highest layer that sets them (machine repository file, then machine owner file, then the repository's file) and a list never appends to another layer's; a repository's file cannot extend a machine file's list.
- A bad shape, an unknown built-in name, a duplicate or built-in extra name, a missing or doubled `prompt`/`run`, or an unknown mode is a problem naming the file and key, and the whole `pillars` key in that file is ignored.
- Disabling every built-in pillar is an error unless an extra runs in each of `light` and `full`: `review` and `prepare` refuse to start, and `settings` lists the problem.
- A review whose change plans no pillar at all fails instead of approving.
- A first review that would be light, with `rules` and `correctness` disabled and no extra that runs in `light`, is a full review instead (the plan says "no light pillar is enabled"), unless the full plan has no enabled pillar either.
- A light follow-up or push re-review in that configuration keeps its scope and effort but runs the enabled full pillars (`design`, `blast-radius`).
- `code-reviewer settings` prints the extras, the layer of each list, and the pillars that may run per mode.
- An extra's model is `pillar.<name>`, else `pillars`, else the `medium` tier, so `models.steps` and `--model` accept `pillar.accessibility`.
- Its findings appear under its name and go through the verifier like any other pillar's.
- `bench` ignores this key.

## `targets`

```yaml
targets:
  disabled: [ratchet-backend:postgres-locking:unneeded-concurrency-guard]
```

- Targeted checks (see [Targeted checks](review.md#targeted-checks)) are all enabled by default.
- `disabled` lists the checks to skip, or `"all"` to switch every check off.
- A check that a rule skill declares (see [Declaring a check in a skill](review.md#declaring-a-check-in-a-skill)) is named `<plugin>:<skill>:<name>`. No check is built in any more, so a bare name is an unknown name, which stops the command.
- The nine checks that moved to rule skills (`untraced-name-passes`, `undecided-input-passes`, `clean-code-newly-reports`, `matcher-input-can-occur`, `gate-scope-has-data`, `restriction-dropped-in-one-pass`, `sibling-keeps-old-shape`, `peers-stand-down` and `unneeded-concurrency-guard`) are named by their identifier, for example `ratchet-backend:postgres-locking:unneeded-concurrency-guard`:

```yaml
targets:
  disabled:
    [
      ratchet-backend:postgres-locking:unneeded-concurrency-guard,
      ratchet-code:lint-rule-authoring:untraced-name-passes,
    ]
```

```yaml
targets:
  disabled: all
```

- Like `pillars`, this key may be set in a machine repository file, a machine owner file, or the reviewed repository's own `.code-reviewer` file, and the highest layer that sets `disabled` wins whole (a repository's file cannot extend a machine file's list; `disabled: []` in a higher layer re-enables all targets).
- An unknown built-in name, a duplicate name, or a wrong shape is a configuration problem naming the file and key and stops commands before any work.
- A well-formed `<plugin>:<skill>:<name>` is accepted without checking that the plugin is installed on the machine, because the config is read before the plugins are.
- `code-reviewer settings` prints the disabled list, the enabled built-in targets (plugin checks are not listed), and layer.

## `models`

- Set `models.prices` in the machine file that selects the models. Rates are in USD per million tokens.
- Omit `cacheWrite` when writes have no separate charge. The example below uses illustrative rates.
- A cost reported by the CLI takes precedence. Otherwise the report labels estimates as API-equivalent and records `estimated: true` in `report.json`.
- Run `doctor` to find missing Codex and agy prices. Without a price or reported cost, the report shows `unknown` and the ceiling covers only known spending.

```yaml
models:
  prices:
    example-model: { input: 1, cachedInput: 0.05, output: 5, cacheWrite: 2 }
```

```yaml
models:
  tiers:
    small: [{ harness: claude, model: haiku }]
    large:
      - { harness: claude, model: opus }
      - { harness: claude, model: sonnet }
  steps:
    select: small
    pillar.design: large
    verifier: [{ harness: claude, model: opus }]
  retry:
    maxWaitSeconds: 600
```

- Which harness and model each step runs on.
- `tiers` name `small`, `medium` and `large`, each an ordered list of `{harness, model}` candidates (a Codex or agy candidate also needs `readsOutsideCheckout: true`, accepting that it may read files outside the checkout, or it refuses every step); unset, they are Claude's `haiku`, `sonnet` and `opus`.
- `steps` maps a step to a tier name or to its own ordered list.

| Model step                                                    | Use                                                                                                                 |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `select`, `pillars`, `verifier`, `verifier.light`, `evidence` | Selection, pillar group, standard or light verification, evidence                                                   |
| `learnings`                                                   | [Learnings read](#learnings), default `small`                                                                       |
| `focus`                                                       | [Requester focus](review.md#requester-focus)                                                                        |
| `coverage`                                                    | [Coverage pass](review.md#coverage-pass), default `medium`                                                          |
| `followUp`                                                    | [Verifier follow-up subagents](review.md#follow-up-rounds-from-the-verifier), default `medium`                      |
| `pillar.<name>`                                               | Built-in or configured pillar, including `pillar.guard` for the [regression guard step](review.md#regression-guard) |
| `replies`                                                     | [Reply-only re-assessment](replies.md), default `medium`                                                            |

- A pillar uses `pillar.<name>`, else `pillars`, else the model the plan chose for it; `focus` uses itself, else `pillars`, else the `medium` tier; light reviews use only `verifier.light`.
- Since 2026-12-05 `verifier` defaults to the `medium` tier (Sonnet), like `verifier.light`; `verifier: large` puts a full review's verifier back on Opus.
- A step that is not set runs exactly as it would without this key, and a set key replaces only that key.
- The pillars' `explorer` subagent runs on the `small` tier: the model of its first `claude` candidate, else Haiku.
- It has no step of its own.
- The harnesses are `claude`, `grok`, `codex` and `agy`; a name that is not registered is a problem.
- Selecting `grok`, `codex` or `agy` sends the pull request's diff and files to that provider.
- A free model (an id ending `-free`) may not run `verifier`, `verifier.light` or `replies`, in any candidate.
- A tier carries its models into every step that defaults to it, so a free model first in `tiers.medium` reaches `verifier`, `verifier.light` and `replies`: that config must set `models.steps.verifier` (and `verifier.light` and `replies` under `models.steps`) to a tier name or a list of paid models.
- Without them the machine config is a problem that stops every command before any work, and the message names the step and the key to set.
- `pillar.history` and `evidence` run with reads alone on agy and Grok.
- Evidence with source `env` variables requires Claude.
- A `pillars` list reaches history unless that step is set.
- For correctness and the verifier, Grok and Codex omit optional [references](#references) and [record the omission](review.md#running-a-review).
- When checking for SQL in code, `select` can read files and, on supported harnesses, run `ast-grep scan --config`.
- Otherwise it requests no tools, as do `replies` and `learnings`.
- Claude and Grok disable tools.
- With `readsOutsideCheckout: true`, Codex runs these steps even on a shared tier.
- The deprecated `noToolsShell` key is accepted and ignored.
- Codex keeps its offline read-only shell and [records the limitation](review.md#running-a-review). agy requires `readsOutsideCheckout: true`.
- Both agy and Grok record the no-tools limitation.
- A step tries its candidates in order.
- A rate limit or an overloaded API waits (the delay the harness reports, else exponential backoff with a cap) and retries the same candidate until `retry.maxWaitSeconds` (default 600) of waiting is spent in that step, then moves to the next candidate.
- An authentication failure or a usage limit (waiting does not help) moves on at once, and so does a failure of the harness itself: a timeout (including Codex [shell commands that hung](review.md#hung-shell-commands)), a crash with no result, a rejected flag, or output that is not a result.
- A broken non-Claude harness therefore gives way to the next candidate.
- A failure that carries a model answer (a turn limit, say) is the step's failure, and so is running out of candidates.
- `report.md` lists the harness and model each step ran on and how long it waited, and under the table a line for every configured candidate the step moved past (`skipped agy gemini-4-neon: refused (...)`) with why: refused, auth, usage limit, a spent wait budget, or the kind of harness failure.
- `report.json` carries the same as `skipped`.
- `--model step=harness:model` on `review` and `run` sets one step for that run and beats the config.
- Repeat it for a step to give that step ordered fallbacks.
- A model ending in `+outside` (`--model followUp=agy:gemini-4-hydrogen+outside`) sets `readsOutsideCheckout: true` on that candidate, accepting what the config key accepts; it is never implied by the harness, so a Codex or agy candidate without it refuses every step.
- Use `--model select=codex:m+outside` for selection.
- The deprecated suffix `+outside+shell` is an alias of `+outside`.
- A bad step, harness or value, or a free verifier or shell-less history or evidence list, is a usage error.
- An unknown tier, step or harness, an empty list, a candidate a step cannot use as above, or a value of the wrong type is a problem naming the file and key, and the whole `models` key is ignored.
- It is machine-only even with `trustRepoConfig`: a repository's own file cannot set it, and says `models is machine-only; ignored`.
- The highest machine layer that sets it is used whole.
- `code-reviewer settings` prints the resolved table.
- `bench` ignores this key and always runs the defaults, so scores stay comparable across machines.

## `limits`

```yaml
limits:
  maxCostUsd: 5
  runTimeoutSeconds: 1800
  pillarJobs: 3
```

| Key                            | Meaning                                                             | Default                        | Range / type     |
| ------------------------------ | ------------------------------------------------------------------- | ------------------------------ | ---------------- |
| `maxCostUsd`                   | Cost ceiling per review, in US dollars; see below.                  | 25                             | number above 0   |
| `runTimeoutSeconds`            | Time one pillar, verifier, evidence run may take.                   | 1800                           | integer 60-14400 |
| `stallTimeoutSeconds`          | Time a run may write no output before it is killed as a timeout is. | off                            | integer 60-3600  |
| `codexFullStallTimeoutSeconds` | Silence allowed for full Codex runs.                                | inherits `stallTimeoutSeconds` | integer 60-3600  |
| `codexCommandIdleSeconds`      | Silence allowed after a Codex command completes; see below.         | 120                            | integer 60-3600  |
| `selectTimeoutSeconds`         | Time the skill-selection call may take.                             | 120                            | integer 10-1800  |
| `contextDeadlineSeconds`       | Time the whole context build may take; see [context](context.md).   | 60                             | integer 5-600    |
| `pillarJobs`                   | Pillars that run at once; `--jobs` beats it.                        | 3                              | integer 1-16     |

- Every key is machine-only, because a longer timeout or more parallel pillars can raise what a review costs and a repository must not set its own: the reviewed repository's own file, with or without `trustRepoConfig`, says `limits is machine-only; ignored`.
- Unlike the other layered keys, each `limits` key resolves on its own: the highest machine layer that sets that key wins, a key no layer sets takes the default, so a repository file that sets only `pillarJobs` keeps the owner file's `maxCostUsd`.
- A bad value, an out-of-range number or an unknown key is a problem naming the file and key, and the commands above stop with it before claiming anything, so a ceiling is never dropped silently.
- `code-reviewer settings` prints every resolved value, and `maxCostFrom` says which machine layer set `maxCostUsd` (`null` means the built-in default of 25).
- `bench` ignores this key.
- The posted-text length targets (1,200 and 800 characters), the caps in the context sections and the other fixed numbers stay fixed; `post` takes `--body-target` and `--inline-target` for one run.
- The ceiling is a circuit breaker against a runaway run, not a budget to tune a review to.
- A normal review costs a few dollars, so the default of 25 is reached only by a run that has gone wrong; raise it for very large pull requests.
- Before it starts each step, a review compares known spending with `maxCostUsd`.
- At or above it the step does not start and the review stops whole: it fails with `cost ceiling reached ($X of $Y)` and the name of the step that did not start, writes no `review.json` or report, and derives no verdict, so there is nothing to post.
- It never produces a partial review.
- The run directory keeps what the finished steps wrote.
- Reported costs and [API-equivalent estimates](#models) count for both successful and failed attempts. Steps already running finish.
- Steps that run at once (the pillars at `--jobs` above 1) are checked as each starts, so the total can pass the ceiling by what those steps cost; a review whose last step crosses the ceiling, with nothing left to start, finishes normally.
- A review stopped by the ceiling is not a harness failure and adds nothing to `harness-failures.jsonl`; its tracker row is `failed` with that reason and keeps the cost spent.
- `run` holds it for a human (see [Unattended runs](run.md#when-the-cost-ceiling-stops-a-review)).
- `--max-cost USD` on `review` and `run` sets the ceiling for that run and beats the config.
- A value that is not a number above 0 is a usage error.
- Codex can be silent after a command while it reasons. Neither silence nor a live process tells us whether the model is still working.
- To allow more time, set `limits.codexFullStallTimeoutSeconds` to 600 alongside `stallTimeoutSeconds: 300`. Full reviews use medium effort. The override covers medium, high and xhigh Codex steps, excluding skill selection. Light reviews and other harnesses keep their ordinary limit.
- The override must exceed the ordinary stall limit when set and stay below `runTimeoutSeconds`. This also delays fallback for a frozen turn. With neither stall limit set, only the run deadline applies before an answer, except for the Codex wait after a completed command below.
- When a pillar, verifier or evidence process writes nothing to stdout or stderr for the configured interval (for Codex, nothing to stdout: its stderr does not count as activity), the runner kills it, records a timeout and moves straight to the next candidate, if any.
- `codexCommandIdleSeconds` is a shorter wait for one case. When a Codex step's last stdout event is a completed `command_execution` and no further event arrives for that long, the runner kills it as a stall, records a timeout and moves to the next candidate, as above. A healthy step prints an event every 1-2 seconds after a command, so a longer silence there means the response stream is dead (#716).
- It is on by default, applies even when `stallTimeoutSeconds` is unset, and does not touch the other windows: a step quiet at any other point keeps `stallTimeoutSeconds` or `codexFullStallTimeoutSeconds`.
- Codex overlaps commands, so the wait starts only once no command or other item is still running.
- A value you set must be less than `runTimeoutSeconds`. The built-in 120 is not checked, so a `runTimeoutSeconds` of 60-120 stays valid: the run deadline fires first.
- The failure message says it stalled (`no output for N seconds`) so it can be told from a run that hit `runTimeoutSeconds`.
- Codex's stderr is saved beside its transcript as `transcripts/*-codex-*.stderr.log` (the last 1 MiB), so reconnect notices from a hung response stream survive the step.
- It applies only to harnesses that print while they work (Claude with its transcript output, and Codex), never to a harness that prints once at the end.
- It must be less than `runTimeoutSeconds` (the built-in 1800 when unset); otherwise the command stops before any work with an error naming both keys.
- Claude can print a structured answer while an explorer is still working.
- The runner waits for every dispatched agent to finish before it can keep an answer.
- The next successful top-level result starts a 30-second wait for the CLI to exit, even with `stallTimeoutSeconds` unset.
- If an agent is still pending at the run deadline, the step times out.
- If the CLI exits cleanly while an agent is pending or before printing a fresh answer after completion, the step fails as incomplete.
- In both cases the runner discards the early answer.
- Any further stdout or stderr cancels that wait until the next result.
- After 30 seconds of silence the runner sends SIGTERM, then SIGKILL if the CLI is still alive five seconds later.
- This also applies to Claude steps that print one JSON object.
- If the runner ends the CLI after its answer, including at an earlier run deadline, it keeps the answer and sets `ran.killedAfterResult` to `true`.
- The progress line and the Models table in `report.md` identify the hang.
- Otherwise a run that passes `runTimeoutSeconds` or `selectTimeoutSeconds` fails as a step does today: it is reported, the review goes on, and a review missing a step never approves.

## `labels` and `checkRun`

- Label names and the name of the GitHub check are set in the same files; an owner file cannot set `consumes`.
- This example is in JSON, the format of `<owner>.json`; the same keys work in YAML.

```json
{
  "labels": {
    "requested": "final-review:requested",
    "processing": "final-review:in-progress",
    "held": "final-review:held"
  },
  "checkRun": { "name": "Final Code Review" }
}
```

- `labels`: each key is optional and defaults to the value shown. `requested` asks for a review,
  `processing` marks one running, `held` marks a finished review waiting for a person to post it.
  There is no label for a posted or an approved head: the check (below) records that. A
  `labels.completed` or `labels.approval` key stops the command with a message naming the file and
  key; delete it. `held` is what keeps
  another machine, which sees only labels, from claiming a pull request whose review is waiting:
  `claim` declines it (`held for a person`) even when a person adds the request label again, and
  `claim --force` clears it. The hold covers only the head it was placed on: when a commit or
  force-push reached the pull request after the `held` label, `claim` and `run` review the new head
  and clear the stale label. The held head is read from the pull request timeline (GitHub's own
  event order, not commit dates a pusher controls). A force-push drops the replaced commits from the
  timeline, so a hold placed before one often has no head left to read; once a force-push follows
  the `held` label, the head it pushed and any commit pushed after it count as the head moving. When the held head cannot be read,
  the hold stands and the reason says so and how to release it. `post`, `skip` and `abort` clear it too. `abort --requeue` is the only
  path that puts `requested` back, for a failure worth one retry.
- `checkRun`: always on; `name` defaults to `Final Code Review`, and `null` is not accepted. Under
  the GitHub App, `claim` opens a check run at the head (`in_progress`) and fails, giving the claim
  back, when it cannot; and `post`, `abort` and `skip` complete that same run:
  success, failure or neutral from the verdict with `details_url` set to the first review;
  `cancelled` with a reason for `abort`; `skipped` for `skip`; and `action_required`, titled
  `Held for a person: <reasons>` and linking the pull request, for a review `run` holds. A later
  process finds the run by name and head SHA (the newest of this App) and completes it, creating
  one only when none exists. `run` writes all of these (see [run](run.md#the-check-run)). A
  completion that fails is not silent: `post` and `skip` exit non-zero, and `run` lists it in
  `attention`. Under the
  local `gh` login the same states are written as a commit status whose context is the configured
  name, with `target_url` set to the review (a held review is `pending`); `via` in the result says
  which.
- `consumes` is valid only in a repository file.
- `code-reviewer settings --repo owner/name` (or `--owner LOGIN`) prints the resolved settings, including the names of the evidence sources and analysis tools and the layer they came from.
- `code-reviewer skip` closes out a pull request the plan will not review: it posts one COMMENT review on the head with a `verdict=Skipped` marker, then swaps the labels.
- `status` exits 0 for a skipped head whose check finished (it never counts as approval), `claim` declines it like any reviewed head unless `--force`, and a later review treats it as a first review.
