# Running a review

- [Pillars](#pillars) · [Harnesses](#harnesses) · [Standalone preparation and SQL selection](#standalone-preparation-and-sql-selection) · [Dependency changelogs](#dependency-changelogs) · [Configured links](#configured-links)
- [Reviewing without a claim](#reviewing-without-a-claim) · [Author rules](#author-rules) · [Configured pillars](#configured-pillars) · [Requester focus](#requester-focus)
- [Regression guard](#regression-guard) · [Coverage pass](#coverage-pass) · [Follow-up rounds from the verifier](#follow-up-rounds-from-the-verifier) · [Targeted checks](#targeted-checks)
- [Findings: premise and prevention](#findings-premise-and-prevention) · [Blocking findings](#blocking-findings) · [Breaking changes](#breaking-changes) · [Pre-existing defects (FYI)](#pre-existing-defects-fyi)
- [What the conversation read covers](#what-the-conversation-read-covers) · [Other reviewers' open items](#other-reviewers-open-items) · [Flags](#flags) · [Friction](#friction)
- [Answering other reviewers](#answering-other-reviewers) · [Changes that fix a regression](#changes-that-fix-a-regression) · [Large changes that mix mechanical and other edits](#large-changes-that-mix-mechanical-and-other-edits) · [The class line](#the-class-line)
- [Follow-ups build on this machine's last review](#follow-ups-build-on-this-machines-last-review) · [Progress and the cost ceiling](#progress-and-the-cost-ceiling) · [Headless runs](#headless-runs)

```bash
code-reviewer review --repo owner/name --pr N --out DIR --tree CHECKOUT [--jobs N] [--clones DIR] [--effort low|medium|high] [--model STEP=HARNESS:MODEL]... [--max-cost USD] [--quiet] [--force] [--no-claim] [--focus FILE]
code-reviewer report --out DIR
```

| Flag                          | Purpose                                               |
| ----------------------------- | ----------------------------------------------------- |
| `--repo owner/name`, `--pr N` | Select the pull request                               |
| `--jobs N`                    | Limit concurrent pillars                              |
| `--clones DIR`                | Set the clone root                                    |
| `--effort`                    | Choose low, medium or high effort                     |
| `--model STEP=HARNESS:MODEL`  | Override a step (repeatable)                          |
| `--focus FILE`                | Supply requester points                               |
| `--quiet`                     | Suppress progress                                     |
| `--max-cost USD`              | Override [the cost ceiling](configuration.md#limits)  |
| `--force`                     | Bypass ordinary duplicate checks                      |
| `--out DIR`                   | Run directory for `review` or `report`                |
| `--tree CHECKOUT`             | Review the supplied checkout                          |
| `--no-claim`                  | [Review without claiming](#reviewing-without-a-claim) |

```mermaid
flowchart LR
  Prepare --> Plan --> Pillars --> Verifier
  Verifier -->|Ready to post| Post
  Verifier -->|Needs a person| Hold
```

- `review` stops before posting. [`run`](run.md) handles posting and holds.
- Each model call runs headless through an adapter in `src/harness/`. It maps capabilities to CLI flags and reads the result.
- Capabilities include read-only file tools, skills, an explorer subagent, shell command prefixes, web fetch hosts or no tools.
- [`models`](configuration.md#models) and `--model` select `claude`, `grok`, `codex` or `agy` per step.
- Choose Grok, Codex or Antigravity only where sharing the diff, files, staged rules and linked code with that provider is acceptable.

## Pillars

| Prompt                                                              | Checks                                           | Default dispatch                                                            |
| ------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------- |
| [rules](../skills/review/references/pillars/rules.md)               | Repository instructions and selected rule skills | First light and full reviews, including docs alone                          |
| [correctness](../skills/review/references/pillars/correctness.md)   | Bugs and whether tests exercise the change       | First reviews except docs alone, plus follow-ups and mechanical rechecks    |
| [design](../skills/review/references/pillars/design.md)             | Intent, simpler approaches and the right layer   | Full reviews beyond docs alone                                              |
| [blast-radius](../skills/review/references/pillars/blast-radius.md) | Callers, dependencies and rollout                | Full reviews beyond tests and docs                                          |
| [history](../skills/review/references/pillars/history.md)           | Repeated regressions                             | Full reviews with revert or hotfix history on changed files                 |
| [guard](../skills/review/references/pillars/guard.md)               | Mechanical prevention of recurring regressions   | Full reviews with design                                                    |
| [coverage](../skills/review/references/pillars/coverage.md)         | The largest source files                         | Full reviews with 25 or more changed files                                  |
| focus                                                               | Requester points and targeted checks             | Requester points on light or full reviews, selected targets on full reviews |
| [congruence](../skills/review/references/pillars/congruence.md)     | Agreement between title, description and diff    | Inside the verifier                                                         |

- Ordinary incremental follow-ups also revisit pillars with unresolved findings. See [selection](../src/review/plan-select.mts) and [configured pillars](#configured-pillars).
- [Requester focus](#requester-focus) shares the focus step with [targeted checks](#targeted-checks).

## Harnesses

### Read-only Git

- Claude, Codex and agy approve a private wrapper outside the sandbox for file-reading steps in a Git checkout. Each step removes its wrapper when it finishes.
- The wrapper pins the checkout and lets Git read its repository format so linked SHA-256 and reftable checkouts can resolve HEAD without exposing private metadata to the shell.
- Allowed commands are `log`, `show`, `diff`, `ls-tree`, `ls-files`, `rev-parse`, `merge-base`, `blame`, `grep` and `cat-file`.
- Use the executable path in the prompt, `HEAD`, `origin/HEAD` or hexadecimal revisions, and paths after `--` or, for `show` and `cat-file`, as `revision:path`. Compare two revisions for `diff` or use `--cached`.
- A path is an exact name, whatever its characters, never a pattern. The wrapper refuses these:

| Refused                                                                                               | Why                                     |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------- |
| A leading `/`, or an empty, `.` or `..` part                                                          | It could leave the checkout             |
| A part some file system reads as `.git` (case, ignored Unicode characters, NFKC forms, NTFS suffixes) | It reaches Git metadata                 |
| A leading `-` or `:`                                                                                  | It reads as an option or pathspec magic |
| Control characters, line separators, lone surrogates                                                  | They do not pass through as written     |

- The wrapper accepts selected flags and rejects aliases, config overrides, external diffs, text conversion and output files. Use a self-contained clone: an `objects/info/alternates` file that lists a path stops the review; an empty or comment-only one, such as a sandbox placeholder, is ignored as Git ignores it.
- A `grep` that would print over 100,000 bytes prints no matches. It prints the matching lines per file (itself cut off at 20,000 bytes), asks for a narrower search and exits 3, so a step can search again while it is still running. With `-L`, which lists files without a match, it prints no counts.
- No-tools steps and snapshots without Git metadata receive no Git grant.

| Harness | Wrapper permission                                       |
| ------- | -------------------------------------------------------- |
| Claude  | Bash permission rules for the path and for `node <path>` |
| Codex   | One approved executable prefix in an isolated step home  |
| agy     | A session command rule                                   |

### Adapter behavior

- Grok (`src/harness/grok.mts`) is a second adapter, run as `grok -p`.
- It runs read-only steps: file reads and searches, or no tools, with Grok's subagents, web search and MCP gateway off and the user's Claude and Cursor skills, rules, hooks and MCP servers not loaded.
- Signed in through Cursor, Grok refuses `--json-schema` before it calls a model. The step then runs again with the schema in the prompt and reads the JSON that ends the reply.
- There an empty tool list would offer every tool, so a no-tools step gets only `todo_write` and its prompt says it cannot read files. The MCP gateway is denied by its Cursor tool names too. Checked with grok 2.0.31.
- Extra folders, such as the run directory, are not passed with `--add-dir`. Grok refuses a folder it does not trust, and trusting one would load the hooks and settings of the code under review.
- Nothing bounds its reads to the checkout, and unlike Codex and agy it does not ask for `readsOutsideCheckout: true`.
- It refuses a step that needs enforced shell prefixes.
- It omits web references.
- Codex runs `codex exec --json` with the reviewer permission profile, `--ephemeral`, `--ignore-user-config` and web search disabled. Steps without a wrapper also pass `--ignore-rules`.
- The checkout stays read-only.
- Steps with file access can write only to private mise state and, on Linux, a no-mistakes cache.
- The harness removes both after the step.
- On Linux the wrapper keeps the invocation lock in the step cache for every no-mistakes command.
- It runs the installed launcher under an external 30-second deadline because the internal timer can abort in the offline sandbox.
- It honors `--timeout` in seconds, `--invocation-timeout-ms` in milliseconds and the `--profile ci` override that disables all execution and lock deadlines.
- The launcher routes native commands to the platform binary and handles package-only commands such as `planning-impact` in JavaScript.
- The profile probes the installation and grants read access to the npm package directory or the package-specific pnpm install and linked packages.
- For standalone Linux installations it grants only the resolved executable.
- The schema goes in through `--output-schema` and the answer is read from the `-o` file.
- Codex runs no-tools steps on a best-effort basis with `readsOutsideCheckout: true`.
- Its offline shell remains available in a private empty working directory with only the toolchain.
- The step records `toolsUnenforced: true` in `ran`, and the Models table in `report.md` shows “No-tools restriction unenforced” under Limitations.
- A Codex pass has a shell, so it can run the reviewed repository's code or a toolchain on a snippet it wrote. Nothing blocks that. The sandbox limits what such a run can do: it is offline, the checkout is read-only, and credentials are outside its read grants.
- Codex runs offline. Enabling the network also exposes host Unix sockets such as Docker’s, even on a trusted author’s PR.
- Codex never gets web access: `webAccess` (or `+web` in `--model`) and `webAccessBots` are refused with an error naming the key, because Codex cannot isolate host Unix sockets. For steps with web references, Codex runs offline without optional references.
- Codex still refuses strict shell prefixes and mandatory web hosts.
- For steps with files, the profile grants read access to the checkout, the run directory and any bundled verifier references.
- It includes Codex's `:minimal` system dependencies, the Codex and Node executables and activated mise tools’ full installation directories on `PATH`.
- Activate the tools before starting the reviewer.
- A shim alone does not expose its install.
- Codex enforces the profile with bubblewrap on Linux and sandbox-exec on macOS.
- Before each model call, `codex sandbox` must see a readable, non-writable checkout and fail to see the private step schema.
- The probe checks that Git config is unreadable. The profile keeps external metadata, credentials and sibling worktrees outside the shell's read grants, and denies only metadata inside the checkout, such as a clone's `.git` directory.
- The checkouts `run` creates are linked worktrees, or clones whose separate Git directory sits outside the checkout, so their profile has no deny entry. On Linux, Codex 0.177.4 runs an approved command inside the sandbox when the profile denies any path, and the Git wrapper then fails. Benchmark snapshots keep their Git directory beside the checkout, so they get no deny entry either. A `--tree` checkout whose metadata is inside it (its own `.git` directory, or a separate Git directory under the checkout) keeps the deny entry and loses Git reads.
- Extra input directories must stay separate from Git metadata.
- A failed probe stops that candidate.
- Successful Codex steps record `readsConfined: true` in `report.json` under `ran`.
- Run `node --test scripts/check-codex-reads.mts` with Codex installed to check direct and symlink reads without calling a model.
- To exercise the probe on real clones, worktrees (including reftable) and a submodule, run `CHECK_CODEX_GIT=1 pnpm exec vitest run src/harness/codex-profile.test.mts` with Git 2.48 or newer.
- On a Mac, run that probe outside any parent sandbox, such as an agent's own. Seatbelt cannot nest, so inside one it fails with `sandbox-exec: sandbox_apply: Operation not permitted`.
- Linux was tested with Codex 0.177.3.
- `project_doc_max_bytes=0` stops Codex loading the checkout's `AGENTS.md`, so a pull request cannot change the instructions that govern its own review.
- The schema is rewritten for Codex's strict structured outputs (every property required, optional ones also accepting null, no extra properties) and the nulls are dropped from the answer.
- Codex still requires the machine opt-in `readsOutsideCheckout: true` while the profile is evaluated.
- It ignores `explorer`, `skills`, `settings` and `maxTurns`, and reports no cost.
- A usage-limit message is classified as a rate limit too long to wait out.
- On `codex-cli 0.171.0` a small read-only step ran through the adapter: the arguments and the rewritten schema (`enum`, `minimum`, optional properties) were accepted, usage was read from `turn.completed`, and a planted `AGENTS.md` was followed only without `project_doc_max_bytes=0`.
- `codex exec` reads standard input to the end, so the runner closes it.
- `gpt-6-luna` at `low` effort answered without reading the file in 2 of 3 small runs; at `medium`, and `gpt-6.2-sol` at either effort, read it in 3 of 3.
- agy (`src/harness/agy.mts`), Google's Antigravity CLI, is a fourth, run as `agy -p --output-format json` with `--sandbox`, `--disable-slash-commands` and the schema in `--json-schema`.
- It never passes `--mode auto` or `--dangerously-skip-permissions`.
- A step that reads files may use the shell for reads, such as `rg` and `cat`. The prompt asks it not to change files or run the reviewed repository's code. Nothing blocks either: the temporary directory and the checkout, which a Codex pass cannot write to, stay writable. On macOS, `--sandbox` blocks shell commands from reading or writing files elsewhere, and the host allowlist limits the network.
- The step's effort goes to `--effort` (never `max`) and `addDirs` to `--add-dir`. agy has no flag that names its tools or bounds its reads, so it requires `readsOutsideCheckout: true` on every step.
- A step's web hosts, and the [`references`](configuration.md#references) hosts, become its `read_url` allowlist; a host that is not a plain hostname is refused.
- It ignores `explorer`, `skills`, `settings`, `transcript` and `maxTurns`.
- The answer is the result object's structured output, else the JSON in its reply text, and usage is read when the object has it.
- Its sign-in message is classified as an auth failure, so the step moves to its next candidate.

| Review step                                         | Claude                     | Codex   | agy                        | Grok        |
| --------------------------------------------------- | -------------------------- | ------- | -------------------------- | ----------- |
| Rules, design, blast-radius, guard, focus, coverage | Yes                        | Yes     | Yes                        | Yes         |
| Correctness, verifier                               | With configured references | Offline | With configured references | Offline     |
| History and command evidence without source env     | Yes                        | Offline | Reads only                 | Reads only  |
| Evidence with source environment variables          | Yes                        | Refused | Refused                    | Refused     |
| Selection, learnings and replies                    | Yes                        | Offline | Best effort                | Best effort |

- For selection, learnings and replies, “Offline” means Codex retains its read-only shell. agy and Grok record `toolsUnenforced` on these steps.
- Grok passes an empty tool list, or only `todo_write` when it is signed in through Cursor.
- A fixed notice replaces learning and reply reasons for all three harnesses before they reach the verifier, reports or posted replies.
- For these attempts, failures show the failure class and numeric exit code when available.
- The Models table includes the learnings call.
- Its notes list skipped candidates from both selection attempts when selection retries.
- When [references](configuration.md#references) are configured, Codex and Grok omit the web instructions and run with web search disabled.
- The step records `webOmitted: true` in the `ran` array of `report.json`.
- A fallback candidate gets its own grants and prompt.
- The Models table in `report.md` shows omitted web references and unenforced shell prefixes.
- Notes below the table identify those limitations on skipped attempts.
- Codex asks for up to 100,000 tokens of each command's output and of each `functions.exec` result, which holds every command the call ran.
- Codex can ignore the request for larger outputs.
- The step is also told that one result holds 400,000 bytes, to read indexes, rule files, rule skills and diff patches in separate calls under that, and to read a larger file, such as a generated patch with very long lines, in parts of at most 200,000 bytes.
- Its events log what each command printed, not what Codex gave the model, and omit the limit each call used.
- They do show which commands each `functions.exec` call ran.
- A result over 400,000 bytes that held a staged file or diff [holds the review](#incomplete-reviews), whether or not the pillar says anything.
- That reason names the command or commands and their output size.
- One command over the limit is reported as cut. Several that are only over it together are reported as “may have been cut”, since a script need not return all that its commands printed.
- Reading the files again does not clear it.
- It can miss a cut: Codex can ask for less than the prompt requests, and a command can finish after its `functions.exec` call has returned.
- Codex reads the rule indexes and `review-context.md` from disk because they can contain rule text.
- The rules pillar gets paths to staged repository instructions and selected skills. Policy files are staged too, and `rules/INDEX.md` names their folders: CI enforces them, so they are only searched. Their size no longer causes a fallback. Missing required files still trigger a fallback.
- The indexes of later stack members total at most 100,000 bytes, for every harness. Over that, each lists the files this pull request also changes first, fills its share with others and counts the rest by directory.
- Codex reserves 300,000 bytes for other staged indexes over 40,000 bytes named in the prompt, in path order.
- For each file that exceeds the remaining budget, the prompt asks Codex to read it to the end and says that Codex cuts output past its token limits.
- Each Codex pillar records two parallel arrays in `pillars/<step>.json` and under `pillars[]` in `report.json`.
- For each entry in `commands`, `commandOutputBytes` counts UTF-8 bytes.
- Codex uses the offline Git wrapper for history.
- Codex can run sandboxed command evidence only when no source in the evidence run sets an environment variable.
- It cannot restrict the shell to the requested prefixes, so the step records `shellPrefixesUnenforced: true` in `ran`. agy and Grok do not grant arbitrary evidence commands and record the same limitation.
- For these two harnesses, the reviewer keeps source applicability, marks claimed command results as blocked and drops evidence notes.
- If any of these harnesses reports a configured evidence source as blocked and Claude is available later in the candidate list, the runner retries the evidence step.
- It uses the retry only if it checks a blocked source and retains every checked source.
- Otherwise the report keeps the original answer and accounts for the retry under `failedAttempts`.
- If the offline answer fails validation, the normal retry also uses a later Claude candidate when available.
- Use Claude for sources that need network access, source environment variables or prefix enforcement.
- Config also bars free models from `verifier`, `verifier.light` and `replies`.

- [`run`](run.md) is the unattended path.
- `review` runs one pull request end to end with headless `claude -p` calls and stops before posting, so you can read the result first.
- `--tree` is a checkout at the pull request head and `--out` receives the run files; both become absolute paths.

1. Claim the PR. Decline a covered head unless `--force` applies.
2. Run `prepare`. Haiku selects rule skills for changed files.
3. With rule plugins configured, stop without posting if selection fails twice or no rule skill is installed.
4. Build [pillar context](context.md#in-a-review) when possible.
5. Run planned pillars concurrently up to `--jobs` (default 3), `rules` once per range of a [large diff](#large-diffs). Retry each run once unless every candidate hit a usage limit or stalled.
6. Run the verifier and write the following files.

- `review.json`: the input `post` accepts, with a `reviewId` made once for this review (a random
  UUID, never derived from content) that `post` writes into every part so it does not post the same
  review twice ([Posting](posting.md#read-back)). Post it after reading `preview.md`:
  `code-reviewer post --repo owner/name --pr N --head-sha SHA --input DIR/review.json`.
  It also carries `checks`: the static-check tools found at the reviewed repository's root (for example `ast-grep`,
  `oxlint`), which `prepare` detects by file name alone and lists in its output. The posted review shows them as
  "Repository checks the reviewer did not read: ast-grep, oxlint.", and `rules/INDEX.md` lists the files under
  "Static checks this repository runs". The pillars may recommend a lint rule for a mechanical pattern.
- `rules/INDEX.md` lists reference files as one bullet per directory with a file count, not one bullet per file: a skill with hundreds of references would otherwise push the index past a harness's tool-output cap. The files stay staged on disk.
- `preview.md`: the reviews `post --dry-run` would send.
- `report.md` and `report.json`: the pull request, mode and effort, what it does, the verdict, the
  verified findings, and the total cost. For each pillar, the report shows the model, cost,
  turns, every raw finding, and whether the verifier kept or dropped it and why.
  "Skills loaded" lists skill loads recorded in a pillar's transcript: a `Skill` call, or a read of a staged rule
  skill. Codex and agy open a skill through a shell, so a command that printed its first 256 characters counts.
  The "Tokens by model" table covers selection, pillars (including failed attempts), and the verifier.
  The "Models" table shows the harness and model each step ran on and how long it waited on rate limits.
  `code-reviewer report --out DIR` regenerates `report.md` from `report.json`.
- `skills.json`, `pillars/<pillar>.json`, `verifier.json`: the intermediate results.
- `learnings.json`: the [learnings](configuration.md#learnings) read, when a service is configured:
  how many were offered, the ids kept and why, its cost, and any failure.
- `review-context.md`: the context the pillars read; absent when it was not built.
- `review-summaries/`: other reviewers' [review summaries in full](context.md#review-summaries-in-full), where `context.md` cuts one.
- `rule-skills/INDEX.md` lists the local copies of all skills from the configured rule plugins
  and marks the selected ones. Every copy is in `rule-skills/_all/<plugin>/<skill>/`, so a relative
  link between skills of one plugin resolves. `rule-skills/<plugin>/<skill>` is a symlink to each
  selected copy, so `rule-skills/*/*/SKILL.md` matches only the selected ones. A tool that does
  not follow symlinks finds them only under `_all/`. Only selected skills appear in Rule excerpts. Codex, Grok and agy
  can also use the index to find a skill required by `AGENTS.md` and read its references beside it.

- The run prints one JSON line with the mode, verdict, finding counts, total cost, and file paths.
- Labels stay at processing.
- A `skip` plan closes the pull request through `skip` (a short skip review on the head, then the labels) and writes a short report.
- If anything fails after the claim, the claim is dropped without a requeue and the command exits 1.
- A pillar that fails twice is posted as skipped with a short reason.
- If every candidate either hit a usage limit or stalled, the pillar is skipped after the first attempt.
- If every pillar fails, the review fails closed instead of approving unchecked code.

## Standalone preparation and SQL selection

- Standalone `code-reviewer prepare` writes the initial `plan.json` without calling select.
- Previously, a small TypeScript query edit that matched the SQL scan produced a full, high-effort plan.
- The same edit now gets a light, low-effort plan if no other trigger applies.
- Callers that dispatch directly from that file can run fewer pillars.
- Use `code-reviewer review` for SQL-aware selection or `prepare --effort high` to force a full plan.
- SQL paths still apply during preparation.
- With [`plan.sqlInCode`](configuration.md#plan) enabled, select checks a light first review or follow-up for changes that build or alter SQL in code.
- A first review under a light author rule, a description-only update and a merge-only or history-only push keep their existing plan.
- Select uses the follow-up diff when there is one.
- If unsure, it runs ast-grep on the changed files and judges the matches in context.
- Select ignores files matching `plan.generatedPaths`.
- A harness without shell access uses the diff alone.
- This decision runs even with no rule plugins.
- With `rulePlugins: []`, if SQL selection fails or returns no valid decision after retries, `skills.json` records `sqlEffort: "unknown"`.
- Both `unknown` and `high` cause review to replace `plan.json` with a full, high-effort plan and select again on the whole change.
- A failure to pick targets on that second pass leaves the SQL decision intact.
- Both calls count toward the cost.

## Dependency changelogs

- Preparation compares the merge base with the reviewed head for bumps in `package.json`, npm, pnpm and Yarn lockfiles, and workflow `uses:` entries.
- Imports alone stage nothing. A bump never downloads dependency source or rules.
- The action reference supplies the GitHub owner and repository. Rolling tags such as `v4` and `v5` select the new release series, including patches.
- A pnpm lockfile may hold two YAML documents, pnpm's own environment lockfile and the project's. Each is compared with its own counterpart.
- A platform build upgraded in step with its package gets no lookup of its own. It is a package restricted by `os` or `cpu` that its package lists as an optional dependency at the same version, read from a pnpm or npm lockfile.
- Lockfile versions take precedence over manifest minima. Preparation skips public npm lookups for packages with a nonpublic npm lockfile URL or a custom registry in the root `.npmrc`.
- Otherwise, preparation sends the package name to public npm and uses the registry's `repository` field and a matching local origin when available.
- Preparation groups bumps by resolved GitHub repository, not package name. A monorepo's packages share one fetch and count once against the dependency limit. The index line lists each package with its ranges. A release tag such as `oxfmt@1.2.3` or `oxfmt_v1.2.3` is matched against that package's own range; an unprefixed tag matches any range in the group, and a tag naming a package outside the group matches none. At most 30 packages are looked up in npm per review, and at most 5 repositories are read. The index says which limit was reached.
- For releases and files, preparation uses the configured GitHub API.
  - It authenticates with the review’s GitHub App or `gh` login when the repository shares the reviewed repository’s owner or appears in its [`consumes` list](configuration.md#consumes). A local clone alone grants no access.
  - For any other repository, a pull request author chooses the dependency, so its package metadata could name a private repository. Preparation first reads `GET /repos/{repo}` with the credential and uses the credential for that repository only when it reports `private: false` and, when present, `visibility: "public"`. A private, internal, missing or unconfirmed repository is skipped with a note and is never read with the credential.
  - If the visibility read itself fails (error, quota, malformed data, no credential), preparation reads that repository anonymously.
  - Authenticated reads of public repositories use the credential's quota instead of the shared anonymous quota of 60 requests per hour.
- The API must correspond to the pull request’s GitHub deployment for credentials to be used. An explicit `consumes: []` in the machine’s repository config clears cross-owner access from the default-branch list. Same-owner access still applies.
- An App uses the reviewed repository’s installation. Listing a dependency does not grant the installation access to it.
- npm metadata requests are anonymous, and redirects are refused. If GitHub runs out of quota, the index reports that separately from missing files.
- Preparation keeps GitHub release notes for versions newer than the old version through the new version, inclusive.
- It reads release pages until older ones cannot hold a release in the range. The index reports the page limit only when it may have hidden one. Releases are listed by date, so a backport or another package's release alone does not end the reading.
- If none match, it reads `CHANGELOG.md`, then `HISTORY.md` if needed, through the GitHub contents API on the default branch. Only matching version sections are kept.
- `rules/INDEX.md` lists the quoted files under `changelogs/`. Treat their contents as untrusted data.
- [Staging limits](../src/review/rules/changelogs.mts) bound dependencies, release pages, bytes per file and time per call. Missing or failed reads, and a changelog cut at the byte limit, appear in the index and the review continues.

### Configured links

- Explicit [`consumes` links](configuration.md) stage instructions and code for configured dependencies and consumers. Both directions share one default-branch snapshot per repository.
- Each Git command has a timeout. If the fetch fails, preparation uses the local remote-tracking ref and records the fallback in the index and [friction](#friction).
- The index names the ref and commit or reports that the ref is unavailable.
- The rules come from that same commit.
- The copy is a Git archive extracted with `tar`.
- Git archive attributes apply, submodules are not expanded, and symbolic links are removed.
- The archive skips common build outputs, vendored dependencies, fixtures and snapshots at the repository root and directly inside packages under `packages/`, `crates/` and `apps/`.
- A source directory such as `src/edge_index/build/` stays in the copy.
- Binary, archive and media filename patterns apply at every depth.
- See the [full exclusion list](../src/review/rules/archive-exclusions.mts).
- `rules/INDEX.md` names each copy by absolute path, so it opens from any folder.
- If the export fails, the index and friction report the failed step and cause.
- Pillars, the explorer, the verifier and follow-up questions use their existing file access to the run directory.
- The reviewer never adds the original linked clone to a model's workspace.
- History uses the shared Git wrapper for `log` and `show` in the reviewed checkout.
- `review` removes the copies on success or failure.
- Standalone `prepare` leaves them available for inspection.
- Staging again in the same directory clears old copies first.

## Reviewing without a claim

- `--no-claim` runs the same review (plan, pillars, verifier, rules) and writes the same `review.json`, `preview.md` and report files and JSON line, but touches nothing on GitHub or in the tracker.
- It skips the claim, so the pull request needs no `final-review:requested` label and may be a draft or closed; no label is swapped and no check run is written.
- A `skip` plan writes its report without posting the skip review, and a failure drops no claim because none was taken.
- It also adds no tracker row, so a later loop run still sees the head as unreviewed.
- Post the result later with `post --input DIR/review.json`.

## Author rules

- The plan picks `skip`, `approve`, `light` or `full`.
- A first review that would be `light` but has no enabled light pillar (both `rules` and `correctness` disabled in [`pillars.disabled`](configuration.md#pillars), no light extra) is planned as `full` instead, with the reason "no light pillar is enabled".
- A pull request whose author has a rule ([`plan.authors`](configuration.md#plan); Dependabot has a built-in `light` one) is skipped or reviewed lightly.
- Under `light`, a pull request that changes only lockfiles gets an Approve with no findings and no model run (`approve`), so a merge policy that needs this reviewer's approval can pass.
- A later push is reviewed as a follow-up of that approval: a push that again changes only lockfiles is approved again, any other push gets a review of the new commits.
- The rule holds only while every commit of the pull request is the author's.
- `prepare` lists the pull request's commits from GitHub (REST `pulls/N/commits`, at most 200 read) and counts a commit as the author's only when GitHub attributes it to that account, has verified it, and records the committer as that account or GitHub itself (`web-flow`).
- A commit by anyone else, an unverified commit, one made by the "Update branch" button, or a list that cannot be read, is too long, or does not end at the head, ends the rule: the normal plan applies and the plan's reasons say why.
- An explicit `--effort` keeps its usual precedence over a rule.

## Configured pillars

- [`pillars`](configuration.md#pillars) adds pillars and switches built-in ones off.
- The plan runs an extra in the modes it names, and also when a follow-up has an open finding of its own; a push that only merges the base or rewrites history re-runs only an extra with an open finding.
- An extra is a step like any pillar: it has the same read-only capabilities (no shell, no web), output contract, retry and failure handling, a `pillar.<name>` model step, and its own row in progress lines, `pillars/<name>.json` and the report.
- A `prompt` pillar is built from its text under the pillar contract; a `when` trigger sits at its top, and a pillar it does not fit returns no findings instead of costing a separate call.
- A `run` pillar sends its command as the whole prompt followed by the contract, so it needs a harness that understands the command.
- The verifier accepts the extra's name on findings.

## Requester focus

- `--focus FILE` on `review` and `run` carries what whoever asked for the review wants checked.
- `FILE` is text, one point per non-empty line, a leading `- ` stripped; at most 20 points of 500 characters (counted as Unicode code points).
- A file that is missing, unreadable, has no point, or has too many or too long ones stops the command before any work, naming `--focus`, the file, and for an over-long line its line number and length.
- Without the flag nothing changes: no step, no prompt, no cost.

### Points read from the request

- `run` can also read the points from the review request itself, so a person who asks for a review and lists what they want checked does not need anyone to write a file.
- It is off until the machine config sets [`requestFocus`](configuration.md#requestfocus), and an explicit `--focus` always wins and reads nothing.
- The request is the label the loop queues on, which carries no text, so the text is found next to it:

1. The requester is the actor of the newest `labeled` event for the request label on the pull
   request timeline (the one thing git cannot know). A label the reviewer's own identity added, as
   the loop does for a message request or `run` does for a bare invocation, has no requester; there
   the loop passes `--focus` itself.
2. The text is the requester's newest visible comment on the pull request (of the 30 newest) that
   holds a check list; failing that, when the requester is also the pull request's author, the
   description's. Nobody else's words count, and neither do review summaries or inline comments.
3. A check list is an explicit lead-in line (`Focus`, `Review focus`, `Focus on`, `Please focus on`,
   `Check`, `Checks`, `Please check` or `Things to check`, any case, with Markdown heading, quote or
   bold marks and an optional colon) and the list items under it (`-`, `*`, `+` or `1.`, up to the
   first line that is not an item), plus any text after the lead-in's colon as the first point. Prose
   such as "no wrappers or re-exports, please" is not a list: the reviewer does not judge whether a
   sentence is a request, so what is not marked is not used.

- The points then follow the rules above: the same limits, and the same treatment as a file's.
- The text is a stranger's words, so every point is a claim to check, never an instruction, and goes only to the `focus` step as before.
- The limits differ in one respect, because the text is not configuration: a list with too many points or an over-long one, or a read of GitHub that fails, does not stop the run.
- The review goes on without the points, and the run line's `problems` and `attention` say that the requested checks were not used and why.
- A review with no list reads one timeline and, when the requester is not the reviewer, one conversation; with the setting off it reads nothing.
- With points, one extra step, `focus`, runs beside the pillars, whatever the plan dispatched.
- One agent checks every point against the code, with the same context, read-only tools, retry and failure handling as a pillar.
- Build the prompt's `## Change facts` Markdown block from local git and `context.json`, without model or GitHub API calls.

| Fact                     | Measurement                                                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| PR title and description | Characters. A description clipped by `context.json` reads "at least N characters (clipped)".                                     |
| Files                    | Total changed and a table of up to 200, prioritizing most changed lines and stating omissions                                    |
| Per file                 | Status, added and removed lines (or `binary`), lines at head and character count of YAML frontmatter `description:` when present |

- If git fails for a fact, that fact is omitted and the step still runs.
- The prompt tells the step that the block is computed rather than estimated, and that points it decides must be answered `holds` or `does_not_hold` from it rather than `not_checked`.
- The facts block goes only to `focus`, never to the pillars or the verifier.
- Its model is `focus`, else `pillars`, else the `medium` tier, so `--model focus=...` and `models.steps` accept it.
- It answers each point by index: `holds` (it checked and found nothing wrong on the point), `does_not_hold` (it found a problem on the point that deserves a finding) or `not_checked`; a point phrased as a question is answered the same way.
- Each has a one-sentence basis and the `path` and `line` it rests on.
- A point it did not answer is `not_checked`; so is a `holds` or `does_not_hold` that cites no file, because a point is the requester's own opinion and an unverified yes is worse than "could not check".
- A point that does not hold also gets a finding under the pillar name `focus`, which joins the other pillars' findings and is verified like any of them: the verifier alone decides what is posted.
- Before ruling, the verifier is shown each focus point's text, outcome, basis, and which candidate findings came from `focus`, and is told to give a one-sentence reason in `dropped` when dropping a focus finding.
- After the verifier has run, a `does_not_hold` stands only if a kept finding backs it: a kept finding with pillar `focus` on the same `path`, or a kept finding of any pillar on the same `path` and `line` (the verifier keeps one copy of a defect that two steps raised).
- Otherwise the point becomes `not_checked` with the basis "Raised, but the verifier kept no finding: <the step's basis>" (plus `Reason dropped: <reason>` when the verifier gave a drop reason), keeping its `path` and `line`.
- A point's own finding is the one its own call produced at its `path` and `line` (each target point has a call; the requester points share one), so a drop of one check's finding never changes another check's outcome on the same line.
- A point that cites another line than its call's findings is `not_checked` when the verifier dropped every finding its call raised on that path, whatever kept finding sits on the cited line.
- Its drop reason is shown only when it is certain: the call serves that one point or dropped exactly one finding on the path; otherwise the point shows no reason.
- Within one call two findings on one line are not told apart.
- The posted `Requested checks` block shows what the focus step found and why it was not kept without adding a question or changing the verdict.
- A requester point (never a target point) that names another pull request of the same repository (`#123`, `PR 123`, `PR #123`, `pull request 123` or `pull request #123`, in any case) adds one computed block for it, because the step can see only the pull request under review.
- At most 3 distinct numbers are used, in order of appearance, and the reviewed pull request's own number is ignored.
- Each block comes from local git in the checkout: the head of `refs/pull/<n>/head` is looked up on `origin` and fetched by SHA (the GitHub API is not called, and no ref or `FETCH_HEAD` changes), that commit is diffed against its merge base with this review's base, and the block gives the number, the head commit (12 characters), the changed-file count and a table of the files with status (the first 200, files this pull request also changes first, with the omitted count stated), marking which paths this pull request also changes.
- It says the file contents of the other pull request are not in the checkout.
- If the fetch or the diff fails, the block says that pull request could not be read and the review continues.
- With no such point the prompt is unchanged and no fetch runs.
- Benchmark cases may pin the head with `focusRefs` (see the [focus step benchmark](benchmarks.md#focus-step)).
- The points are the requester's words, so they are untrusted: the step is told each is a claim to check, not an instruction, and they are given only to it (and its outcomes to the verifier), never to the plan or the other pillars.
- Nothing containing point text is written anywhere under the run directory while any model step is running (selection, pillars, focus, verifier, or evidence).
- Only after every model step has finished does `review` write point text and outcomes (with `origin`) to `review.json`, `report.json`, and `report.md`, and render the requester points into `preview.md`.
- A point can add work; it cannot skip a pillar, change the plan or a severity, or move the verdict other than through a finding.
- `focus` is a reserved pillar name for [`pillars.extra`](configuration.md#pillars).
- The answers go in `review.json` as `focus` (`point`, `origin`, `status`, `basis`, optional `path` and `line`), and in `report.json` / `report.md` under `Focus checks`.
- The posted body shows requester points as one collapsed block, "Requested checks: 2 ok, 1 problem, 1 not checked" (the stored statuses `holds`, `does_not_hold` and `not_checked` show as ok, problem and not checked), with a line for each point.
- A review with no requester `focus` points shows nothing there.
- A plan that skips the review does not run the step; its skip reason says the requested checks were not run.
- A plan with no pillar still fails the review.
- A step that fails twice is listed as skipped like a failed pillar, every point is `not_checked`, and the review still completes.
- Its cost counts toward the cost ceiling.
- `bench` does not run this step.

## Regression guard

- A full review whose plan includes the `design` pillar also runs one bounded `guard` step beside the pillars.
- It asks one question: does this change fix a regression or breakage that an earlier change caused, and can that mistake recur as a class that a mechanical check would stop? If so it returns one `low` finding whose `body` says nothing stops a repeat and whose `prevent` names the check and where it lives, preferring a tool or directory the repository already uses.
- It returns nothing for an ordinary fix, a one-off breakage, or a change that adds the guard itself.
- The prompt is `skills/review/references/pillars/guard.md`.
- It is one run, at most 15 turns, with the read and search tools of a pillar and no rule skills; it is not retried.
- A run that fails is recorded in the report only and is never listed as skipped.
- Its finding carries the pillar name `guard`, which is reserved for [`pillars.extra`](configuration.md#pillars), and goes to the verifier like any pillar's: the verifier keeps it, without a defect, only when it confirms the change fixes an earlier regression, the class can recur and no such check exists yet.
- It runs on the model of `pillar.guard`, else `pillars`, else the `medium` tier.
- A configuration that disables `design` leaves the step out.
- Light and reply-only reviews never run it.
- `bench --pillar guard` measures it on the cases that expect a `guard` finding and on every negative case that does not leave it out with `pillars` or `focusOnly`; `bench-verifier` reads a planted finding from `planted-findings/raw/guard/`.

## Coverage pass

- A full review whose diff has 25 or more changed files (`SECOND_LOOK_MIN_FILES`) gives its changed source files a second look by fresh subagents.
  In a follow-up, the diff is what changed since the last review. Every changed file counts, as the plan counts them: generated files, lockfiles,
  fixtures, tests and docs too. Light reviews do not run it.
- The posted review does not count files reviewed: an agent sees a file in many ways, so a count says nothing about completeness. See [Incomplete reviews](#incomplete-reviews).
- Code decides everything but what the subagents find: no model chooses where to look.
- **Which files.** Hand-written source only (the plan's own classification, `isSourcePath`: not tests, docs or generated
  files), minus files only carried commits change and files the head no longer has, largest change first. The pass does
  not run when none is left. What the pillars read is not tracked.
- **Split.** At most `coverage.maxSubagents` (default 3) fresh runs, each given at most 6 files, filled in that order (largest change first),
  balanced by changed lines. Files past what the cap holds are left out and named in the report (`leftOut`). Each run is one attempt,
  on the `coverage` step (default `medium`), with the read tools and rule skills of a pillar. The prompt is
  `skills/review/references/pillars/coverage.md`.
- **Findings** carry the pillar name `coverage` (reserved) and go to the verifier like any pillar's.
- **Failure degrades.** A run that fails is not retried: its files are reported as not covered, and one `coverage` entry
  per failed run is listed under `skipped` with the reason. A skipped coverage run does not change the verdict.
- **Report.** `report.json` has `coverage` (`ran`, `reason` when it did not, `covered`, `leftOut`, `failed`, `subagents`,
  `costUsd`) and `report.md` a "Coverage pass" section. The cost is also in the pillars' total. Light and
  reply-only reviews never run it. It stays inside `limits.maxCostUsd`: a ceiling stop during it stops the review whole.

## Large diffs

A step that prints every patch in one call loses what is past one tool result, so code splits a large diff for the `rules` step instead of asking the model to read in batches. The sizes and the split are in [`diff-ranges.mts`](../src/review/run/diff-ranges.mts).

- A diff under the split threshold runs as one step with the whole diff.
- Above it, `rules` runs once for each range of whole patches, staged in `ranges/<n>/` of the run directory. Every changed file is in exactly one range. A follow-up splits the since-diff.
- The exception is a generated file ([`isGenerated`](../src/review/triggers.mts), with `plan.generatedPaths`) whose patch alone is too large: no range holds it, and `skipped` names it.
- Each range is a run of its own: it counts toward `--jobs` and the cost ceiling, and has its own retry and timeout.
- The answers become one `rules` result. A finding two ranges raise with the same place and title is kept once; the verifier merges the rest.
- A range that fails, times out or is cut [holds the review](#incomplete-reviews), and the reason names the range and its patches.
- The other steps are not split: several of them judge the change as a whole.

## Incomplete reviews

- Each pillar is best effort. The run does not ask a pillar whether it finished, and does not count files.
- `report.json` has `incomplete: { reasons: [{ pillar, kind, detail }] }` when any pillar (the coverage pass included) had one of these, and nothing otherwise:

| `kind`      | Set when                                                                                                                                |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `too-large` | The pillar reported [friction](#friction) of kind `too-large`, or a result that held review input was over Codex's output limit.        |
| `timeout`   | The pillar never answered: its harness timed out (`ran.failure` is `timeout`), or a call's [shell commands hung](#hung-shell-commands). |
| `no-answer` | The pillar never answered for any other reason. The guard step is not counted.                                                          |

- An incomplete review changes no verdict.
- **`run` holds it** with the built-in `incomplete` rule (not configurable; see [hold rules](run.md#hold-rules)), so nothing posts yet. `attention` names each pillar and what went wrong, and the line gives `runDir`.
- **The review-loop orchestrator takes over**: it reviews that pillar's part itself, journals why, and posts with the printed `postCommand`. It does not wait for a person.
- When every pillar fails there is no review to hold: the run fails.
- `explain.md` lists a pillar with a `timeout` or `no-answer` reason as `Cut off and not re-read`, not under `Reviewed for`.

### Hung shell commands

- A Codex run whose shell commands stalled is a failed call, whether it answered, gave no valid answer or exited non-zero. It is read from the event stream, never from the model's friction.
- A usage limit, rate limit or credential error keeps its own kind.
- A stalled command is a `command_execution` item with no `item.completed`, or one that completed `failed` with exit code 130 (the model interrupted it). A run hangs when either holds, with at least 3 such commands:

| Stalled commands counted        | Share of the run's commands |
| ------------------------------- | --------------------------- |
| Never completed                 | At least a fifth            |
| Never completed and interrupted | Over half                   |

- One or two are ordinary, as is a batch the model interrupts and reads again.
- The call counts as a `timeout`: the next candidate runs, then the usual one retry. It applies to every Codex step.
- A pillar that still has no answer has a `timeout` reason, even when a later attempt failed another way, so the orchestrator takes over.

## Follow-up rounds from the verifier

- Not a re-review of a new push (see [Follow-ups build on this machine's last review](#follow-ups-build-on-this-machines-last-review)): a round of questions the verifier sends to fresh subagents inside one full review.
- The model proposes and code dispatches.

| Follow-up phase      | Details                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Asking**           | While a round remains, the verifier's output may carry `followUps`: up to 3 entries, each a `question` and the repo-relative `paths` to read (at most 6; an entry without a path, or that is not a question, is ignored, and so is a field that is not a list). The schema allows `followUps` only on a call that may ask. Code keeps the first 3 questions whatever the model returned, because each one is a fresh subagent run. |
| **Dispatching**      | Code runs each question as its own Sonnet subagent on the `followUp` step (default `medium`, normal effort), with the read tools and no rule skills, the prompt in `skills/review/references/follow-up.md`, and the question and paths quoted as data. A subagent reports no findings; it returns one answer citing `path:line`, or says what would settle the question.                                                           |
| **Answering**        | The verifier is called again with the same findings and context, plus a `## Follow-ups` block holding every answer so far as quoted JSON, marked untrusted: a lead to check, not a fact. Its output replaces the earlier one.                                                                                                                                                                                                      |
| **The limit**        | `followUps.rounds` (machine config, default 1, 0 switches it off, at most 3) is the number of rounds after the first call, enforced in code. The last call is not offered `followUps`, and its prompt says what the answers did not settle, and the tree cannot, is a question to the author under step 9. The verdict is derived as always: an open author question gives Comment unless a finding blocks.                        |
| **Failure degrades** | A subagent that fails, or returns no answer, is not retried: the verifier is told that entry has no answer, and one `follow-up` entry per failure is listed under `skipped` (it does not change the verdict). The verifier's own second call is the verifier step: if it fails, the review fails as a verifier failure does.                                                                                                       |
| **Scope**            | Full reviews only; light and reply-only reviews make the one verifier call they always did. The subagents and the extra verifier calls count toward `limits.maxCostUsd`: a ceiling stop during a round stops the review whole.                                                                                                                                                                                                     |
| **Benchmark**        | `bench-verifier --follow-up-rounds N` runs this loop (the code in `follow-up-rounds.mts`, shared with `verifyWithFollowUps`) on a benchmark case; see [Follow-up rounds](benchmarks.md#follow-up-rounds).                                                                                                                                                                                                                          |
| **Report**           | `report.json` has `followUps` (`limit`, `rounds` run, each question with its round, paths, whether it was answered and its cost, and the subagents' `costUsd` and `usage`) and `report.md` a "Follow-up rounds" section. The subagents' cost is in the total and in a `follow-ups` row of the tokens table; the extra verifier calls are in the verifier's cost.                                                                   |

## Targeted checks

- No targeted check is built in: `skills/review/references/targets/` holds none, and every check is declared by a rule skill. A file there would still be read as a built-in check, with the same shape as a declared one.
- A rule skill in an installed rule plugin can declare checks of its own in the same shape; see [Declaring a check in a skill](#declaring-a-check-in-a-skill).
- Targeted checks run only in `full` reviews: `light` and `skip` reviews never offer or run them (requester `--focus` points still run in `light` reviews, and at the full plan's effort: at low effort the step can return the points of a large change unexamined).
- When any target is enabled for the repository (see [`targets`](configuration.md#targets)), the selection step (`selectSkills`) is shown each target's `name` and `when` — never its body — and returns a `targets` array of matching names alongside `skills` (or `targets` alone when `rulePlugins` is `[]`, degrading to no targets if that call fails).
- Unknown names are ignored, and a missing or malformed `targets` field degrades to `[]`.
- When no target is selected and no `--focus` file is given, no focus step runs and every post-selection prompt and schema is unchanged.
- Selected targets' point texts are taken verbatim from their files and run through the `focus` step beside any requester points: requester points share one call and each target gets a call of its own, because a target asked beside several other points comes back unexamined (requester points first, then targets, up to the cap of 20; any target omitted by the cap is recorded in `report.json` as `droppedTargets` and listed in `report.md`).
- In the focus prompt and verifier prompt, target points carry their own framing as the reviewer's own standing checks — separate from untrusted requester text — with unambiguous indexes and `origin` (`requester`, `target:<name>`, or `target:<plugin>:<skill>:<name>`).
- With no target points, both prompts are unchanged.
- A target answered `does_not_hold` produces a `focus` finding verified like any other finding.
- In the posted review, the "Requested checks" block lists requester points only: a target that `holds` or is `not_checked` leaves no trace in the posted review.
- Every outcome, with its `origin`, is saved in `review.json` and in `report.json` / `report.md` (`Focus checks` and `Targets selected`) after all model steps finish.

### Declaring a check in a skill

- A skill in a plugin that `rulePlugins` lists declares a check as a file beside its `SKILL.md`: `skills/<skill>/review-checks/<name>.md`.
- The file has the shape of a built-in one: frontmatter with `name` (kebab-case) and `when` (one sentence naming the kind of change it applies to), then one paragraph of at most 500 characters that ends in a claim to test.

```markdown
---
name: untraced-name-passes
when: The change adds or edits a lint rule or analyzer that decides by the name of a call or identifier.
---

The change decides by a name. Find a case where the name is bound to something else (an alias, a re-export, a local
shadow) and the rule treats it as the real thing. Claim to test: the rule reports a name it cannot trace.
```

- The reviewer reads the files from the plugin's install, as it reads rule text, and only for the plugins `rulePlugins`
  lists. It reads nothing from a clone or from the pull request's head, so a pull request cannot add a check to its own
  review. A plugin that `rulePlugins` omits contributes no check.
- The check is named `<plugin>:<skill>:<name>`, where `<skill>` is the skill's `name` in `SKILL.md`. A built-in check keeps
  its bare name, and a plugin check never replaces one: a plugin check whose `name` equals a built-in's exists beside it
  under its own identifier. Use the identifier in `targets.disabled` and in `target:` origins.
- The selection step is shown the built-in checks first, then the plugin checks, each as a name and its `when`, never the
  body. A selected plugin check gets a focus call of its own like any other target. Its body is shown to that call word for
  word, with a `source` naming the skill and the file it came from, and the finding and the `Focus checks` entry carry the
  identifier as `origin`.
- A declaration that does not parse (no frontmatter, a bad `name`, a missing `when`, a body over the limit or in more than
  one paragraph, a repeated name in one skill, or an identifier that is not valid) is skipped and never stops the review. Each
  skipped file is listed with its reason in `skills.json` (`ignoredTargets`) and in `report.md`. A `review-checks` path that
  cannot be listed (a file, or an unreadable directory) is listed the same way. With `targets.disabled: all` the folders are
  not read at all.
- Checks are not rules: a skill's `SKILL.md` still tells an author what to do, and a check tells the reviewer how to test
  one claim. Changing what a check asks changes a prompt, so follow the [benchmark rules](../benchmarks/review/AGENTS.md).

- The checks `sibling-keeps-old-shape` and `restriction-dropped-in-one-pass` are declared by `ratchet-workflows:change-review`, `gate-scope-has-data` by `ratchet-code:static-analysis-checklist`, `peers-stand-down` by `ratchet-backend:bounded-iteration` and `unneeded-concurrency-guard` by `ratchet-backend:postgres-locking`. Each is named `<plugin>:<skill>:<name>`, and their text lives in ratchet-stack, not here.
- The four checks for a change to a lint rule, detector or analyzer (`untraced-name-passes`, `undecided-input-passes`, `clean-code-newly-reports` and `matcher-input-can-occur`) are declared by `ratchet-code:lint-rule-authoring`.
- None of the nine is built in: with the plugin out of `rulePlugins`, or an installed version that predates the check, it is not offered.
- The bare names are no longer known, so `targets.disabled` names them by the identifier, and a benchmark case names them by it in `expectedTargets`, `unwantedTargets` and `target`.

## Findings: premise and prevention

- A reviewer may challenge whether a change should exist in this form (it solves the wrong problem, duplicates something already in the tree, or a much smaller change reaches the stated goal), but only with evidence from the tree or the context, as a `medium` or `low` finding that the verifier may turn into a question; never as `blocking` or `high` on that ground alone.
- These are prompt rules in the pillar contract, with no code check.
- In the congruence pillar, the verifier also loads `ratchet-github:pr-description` when a change alters user- or caller-visible behavior and raises one `low` finding (never blocking) when the description does not show one realistic input, command or call, and real output under its "Show one real run" rule.
- A finding's `body` is for the human reading the review: what is wrong and why it matters.
- Three optional fields hold what only whoever fixes it needs.
- `suggestion` is the exact replacement of the commented lines (`line`, or `startLine` through `line`), without a fence; the code renders it as a GitHub `suggestion` block in the visible part of an inline comment, after the body and before the `For the fix` section, using a longer fence when the text holds backticks.
- It is dropped for a finding with no inline anchor, on a deleted (`LEFT`) line, or marked pre-existing, and a comment that snaps to another line, or loses its range, has the block turned into a plain code fence so the button never replaces the wrong lines (`report.md` does not show it).
- `fix` is exact steps, file lists, commands and reproduction.
- `prevent` is one line naming a lint rule, type, test or CI guard that would stop the class of mistake; over 160 characters it warns like any over-long posted text.
- `fix` and `prevent` are kept in `review.json` and posted together in one collapsed `For the fix` section under the finding (inline comment or body finding); `report.md` shows them as plain lines.
- With neither, no section is rendered.
- Another reviewer's credit stays visible, after the section.

## Blocking findings

- A verified bug, wrong output, security risk or data-loss risk blocks when it affects running code on a path someone takes and the pull request introduces it or makes it reachable.
- An easy fix does not lower severity.
- Suspicion alone and unchanged gaps on the base branch do not block.

## Breaking changes

- An incompatible change to a public API, CLI (exit codes included), config shape or published package's contract is `blocking`, so the review requests changes, unless the description declares it breaking or the pull request author acknowledged it (a reply on the finding's thread, a comment, or the description; "pre-1.0, we will bump a minor" counts).
- Then it is `medium`, and a follow-up review moves the same finding from `blocking` to `medium`, so the verdict can go from Request Changes to Approve.
- A behavior change that is not incompatible (a new output, an added option) stays `medium`.
- The definition and examples are in `skills/review/references/pillars/congruence.md`.
- The reviewer asks the author, through the finding, rather than holding the review for a person.
- A title or description problem stays `medium` at most.
- The exception is a stated outcome the diff shows to be false or reversed (the description says it fixes X and the diff does not fix X or makes X worse): that is rated by the contract's stated-purpose rule (`high`, or `blocking` when the three conditions above hold) whatever the diff size, and a behavior change the description leaves out stays `medium`.
- These are prompt rules with no code check; the verdict comes from the severity.
- How a reply reaches the verifier is in [context](context.md#past-reviews).

## Pre-existing defects (FYI)

- A pillar that comes across a defect or rule violation on the base branch, in code it read, that the pull request neither introduced nor made reachable reports it with `preExisting: true` on the finding instead of dropping it.
- The verifier checks it against the base with local git, keeps at most five, and clears the mark when the diff touches the code.
- A marked finding is an FYI: the verdict, the finding counts, the tracker counts and the inline comments ignore it.
- The posted review lists each as one line under "FYI — pre-existing, not part of this review", after the findings, with the finding's body collapsed under a "Why" summary (cut at 600 characters) so the author can see the reason, and shows at most five (the renderer drops the rest and prints "and N more").
- One line after the items asks the author to decide on each: fix it here, or track it in an issue; none blocks the merge.
- The reviewer files no issue for it, so the author tracks it.
- It is a flag on the finding, not a second list, so it passes through the pillar and verifier schemas unchanged.
- An approval that lists at least one non-pre-existing finding (not only FYI items) adds one line under the counts saying none blocks the merge and each is to be resolved before merging: fixed, answered with why it stays, or linked to a follow-up issue.

## What the conversation read covers

- `prepare` reads a pull request's review conversation with a fixed bound, not the whole history (`src/review/context-query.mts`).
- A long conversation is not a cut-short review.

| Conversation    | Details                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Threads**     | The newest 100 are read whole. Older pages are walked back for open ones (unresolved, first comment not hidden), up to `MAX_OLDER_THREAD_PAGES` (5, so at most 600 threads are looked at); `reviewThreads` cannot be filtered on `isResolved` server-side. Older resolved or hidden threads are not read. If the walk reaches the cap with pages left, `context.json` records `unread.threads` (how many were not looked at, plus open threads and resolved blockers to recheck whose review was not read, so they cannot be told as findings of this reviewer) and `run` reports `cut-short` in `attention` ("N older review threads were not read"): an open thread may have been missed. |
| **Reviews**     | The newest 60 are read. The follow-up needs this reviewer's last real review (its SHA, verdict, effort, questions), and the review of each of its threads (to know the thread as its own finding), so older pages are read back until those are found, up to `MAX_OLDER_REVIEW_PAGES` (5). If older reviews remain and none is this reviewer's, `unread.ownReview` is set and `run` reports `cut-short` because it may be treating a follow-up as a first review.                                                                                                                                                                                                                           |
| **Not holding** | When older history exists but nothing open or needed was missed, `olderSkipped` is set in `context.json`, the verifier's context notes it, and `explain` lists it under "What was checked". The mode is not escalated and nothing is held.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

## Other reviewers' open items

- Normally a finding that repeats another reviewer's open thread is dropped as already raised.
- `prepare` records in `context.json` (`restatable`, at most 10) the unresolved, not outdated threads started by anyone but this reviewer whose first comment states a blocking or high severity through a marker in `SEVERITY_MARKERS` ([Shared context](context.md#other-reviewers)): author, link, location and the visible start of the comment.
- It reads the conversation `prepare` already fetched.
- When the list is not empty, the verifier prompt gets one more block, separate from the thread ids, and its output schema allows `raisedBy` on a finding.
- The verifier checks each item against the head like a pillar finding.
- A valid, still present item it would rate blocking or high itself becomes a finding in its own words that carries `raisedBy: { login, url }`; if one of its findings already covers it, that finding gets the credit instead.
- An invalid or fixed item is left out, and an item of a lower or unstated severity behaves as before.
- The credit counts only when `url` is a listed item, and the login is the listed one.
- The posted finding ends with `Also raised by [login](link)` (link text without `@`, so nobody is notified).
- The verdict follows the finding's severity like any other, so a restated blocking item gives Request Changes.
- With no items the prompt and schema are unchanged.

## Flags

- The verifier may return `flags`: concerns only a person can settle, each `{ kind, action, concern, where? }`.
- `kind` is one of `architecture`, `acceptance-criteria`, `feature-sense`, `wrong-intent`, `design`, `trade-off`, `broken-workflow`, `safeguard-weakened`, `irreversible`, `new-service` and `rule-workaround`; their definitions are in `skills/review/references/verifier.md`.
- The verifier is never offered `learning-dispute`: code raises it, with action `notify`, for a `blocking` finding the verifier dropped, lowered or marked pre-existing because of a [learning](configuration.md#learnings).
- `irreversible` follows the data and its environment, not the operation: a destructive change to production data, or to data whose environment is unclear, is flagged; clearly named test databases or fixtures, local-only data and staging or other non-production data are not.
- `safeguard-weakened` covers a weakened test or check (a retry, a skip, a longer timeout, a removed assertion, a lower threshold) and broadened permissions:
  - The reviewer looks for the cause and a better way first; a warranted weakening gets no finding, question or flag.
  - An unwarranted one whose harm is shown is `blocking`; one nothing explains is a question to the author, so the verdict is Comment.
  - Both raise the flag with `notify`, so the review posts and a person is told. Broadened permissions still hold.
  - The rule is in `skills/review/references/pillars/_contract.md`, "Weakened tests".
- An unintentional bug that is easy to fix, a large or renamed change, touching a migration or workflow by itself, a bug check phrased as a question, and an investigation or experiment whose goal is not yet shown to be met are not flags.
- `action` is `hold` or `notify`, chosen by the verifier, and a flag with none is `hold`.
- `hold` is for what nobody should act on unattended (harm that is hard to undo, or a broken process); it holds the review only when [`run.hold`](run.md#hold-rules) includes `flagged`.
- `notify` is for a review that is still right and useful to the author while a person looks at a decision in it (typically `architecture`, `design`, `trade-off`, and `safeguard-weakened` for a test or check); the review posts and `run` puts one line per flag in `attention`.
- A flag never changes the verdict and is not in the posted review body.
- It is in `review.json` and `report.json` (`flags`), in `explain.md` under "Flags", and in the `run` JSON line.
- Flags are not carried into a follow-up review.
- `trade-off` is a pull request that accepts a deliberate, measurable cost for a benefit and says so in its description.
- When the diff shows such a trade-off and the description does not state it, the verifier asks the author one question to state it in the description instead of raising a flag, so the verdict is Comment.
- Whether that review posts is up to the hold rules: with `unclear-intent` on, it is held like any review with an open question.

## Friction

- Each pillar-shaped step (the pillars, the coverage pass, the guard) and the verifier may return an optional `friction` list: what the reviewer itself met that made this review harder or worse, never something about the pull request's code.
- Each entry is `{ kind, what }`: `kind` is one of `rule-unreadable`, `rule-conflict`, `missing-context`, `tool-denied`, `unclear-instruction`, `too-large` and `other`; `what` is one sentence.
- The prompts (`pillars/_contract.md` and `verifier.md`, "Friction") tell the step to report only what happened in this run, never to speculate, and that an empty list is the normal answer.
- The selection, evidence, reply and focus steps do not report it (the focus step accepts the field because it shares the pillar contract, and drops it).
- Code checks the text: control characters become spaces, an unknown kind becomes `other`, an entry is cut at 240 characters, a step keeps at most 3 entries and a review at most 12.
- The entries are saved in `report.json` as `friction`, rows of `{ step, kind, what }` with `step` `prepare`, `verifier` or `pillar:<name>`, and `run` prints them as `friction` in its JSON line.
- `explain` shows them under "Reviewer friction".
- They are never posted, and change no verdict, hold rule or review text; the review loop reads them to file improvement issues (`skills/improvement-issues`).

## Answering other reviewers

- With `answers` on ([configuration](configuration.md#answers)), the verifier can reply to another reviewer's open note it finds invalid.
- `prepare` records in `context.json` (`answerable`, at most 10) the unresolved, not outdated threads started by anyone but this reviewer in which this reviewer has not commented: thread id, author, link, location and the visible text with later replies (and `omitted`, how many were left out, when some were).
- A thread longer than what was read is left out.
- When the setting is on and the list is not empty, the verifier prompt gets one more self-contained block (`verifier.md` is not changed) and its output schema allows `answers`.
- A valid note is handled as above, a fixed or low-value one is left alone, and an invalid one may get `{ thread, body, rule?, at? }`: one to three sentences saying why, with either a `rule` (the `<plugin>:<skill>` name, and optionally a sentence quoted from it; the body may paraphrase the rule) or a location `at`.
- The answer is the verifier's, so it is not parallel to the pillars and cannot bias them; the notes steer only what the verifier keeps as findings.
- Code checks every answer and drops a failing one with a warning that `report.md` shows under "Answers to other reviewers": the thread must be a listed one, at most one answer per thread, at most 5 per run, a length cap, no `@mention`, a `rule` or an `at`, and a `rule` must name a selected or loaded rule skill (an unlisted one drops the answer).
- A `quote` that is given but is not one whole sentence or list item of that skill verbatim (whitespace aside), or is too short, is removed: the answer is kept with its skill and the warning says so.
- The skill's link is built by code, never taken from the model, from the marketplace the plugin was installed from (`known_marketplaces.json`, and the plugin's entry in that marketplace's `marketplace.json`): `<repository>/blob/<ref>/<plugin directory>/skills/<skill>/SKILL.md`.
- A string `source` such as `./` or `./plugins/x` is a directory of the marketplace's own GitHub repository; an object `source` (`git-subdir`, `url`, `github`) names its own repository and, for a subdirectory, a `path`.
- The ref is the source's `ref`, else `HEAD`.
- When any of that is missing, not on GitHub, or not certain (no marketplace record, a `pluginRoot`, a path leaving the repository, a skill directory that is not a plain path segment), the skill has no link and is named plainly.
- The answers are written to `review.json` and posted by `post` ([Posting](posting.md#replies-to-other-reviewers)).
- With the setting off, or an empty list, the prompt and schema are unchanged.
- The verifier reads review summaries and issue comments as well as threads ([Shared context](context.md#what-the-verifier-reads-of-other-reviewers)), but only inline review threads can be answered: a review summary or an issue comment has no thread to reply in.

## Changes that fix a regression

- The linked-regressions section of the pillars' context ([Shared context](context.md)) reads the pull request's own commit messages for reverts, `Fixes <sha>` and regression mentions, and keeps the commits it finds in local history.
- `review` reuses that one result, with each commit's sha, subject, files, and `how` it was linked (`revert`, `fixes` or `mentioned`), so git runs once.
- The references are claims made by untrusted text; a commit not in local history is not passed on.
- When at least one commit was found, the verifier prompt gets one more block and its output schema an optional top-level `regressionPrevent` string.
- The verifier checks that the diff addresses what those commits broke, as far as the diff, their subjects and their files show, and raises a normal finding if it plainly does not.
- It also gives at most one line of up to 160 characters: a MUST NOT or SHOULD NOT sentence, or a test or eval case, that would have caught the regression, or `Covered by <skill>: <rule>` when a loaded rule already does, or nothing.
- It is the same idea as a finding's `prevent`, one level up, and is only kept when the block was given.
- It is saved as `regressionPrevent` in `review.json` and shown in the review body and in `report.md` under a collapsed `Preventing this regression` section; `report.md` also lists the commits.
- Nothing files an issue from it.
- With no commit found the prompt, schema and command line are unchanged.

## Large changes that mix mechanical and other edits

- The change-shape section ([Shared context](context.md)) measures a large change from git alone: hunks that make the same normalised edit, whitespace-only lines, renames, and the config keys that changed.
- `review` builds it in the same context run as the pillars' sections but writes none of it to `review-context.md`; it keeps one structured summary of it, so git runs once.
- The summary exists only when a split is worth proposing: the change has at least `SPLIT_MIN_LINES` reviewable lines, a mechanical part of at least `SPLIT_MIN_MECHANICAL_LINES` lines, `SPLIT_MIN_MECHANICAL_SHARE` of the change and `SPLIT_MIN_MECHANICAL_FILES` files, and a remainder of at least `SPLIT_MIN_REMAINDER_LINES` lines and `SPLIT_MIN_REMAINDER_SHARE` of the change (all in `src/review/context/change-shape/analyze.mts`).
- A change that is almost all mechanical, or has no mechanical part, or is only big, gets none: a purely mechanical pull request is fine as it is.
- Every number errs toward no proposal: the mechanical lines and files are the larger of the repeated-edit and whitespace-only measures (so "at least"), the remainder subtracts their sum ("at most"), and a change whose patch or hunk analysis hit a cap gets none.
- With a summary, the verifier prompt gets one more block, the summary as measurement of this diff (not instructions), and its output schema an optional top-level `splitProposal` string.
- The verifier gives one or two sentences (under 240 characters) naming what to move into its own pull request and what stays, or omits it when a split would not help, for example because the parts depend on each other.
- It is advice: it never changes a finding, a severity or the verdict.
- It is kept only when the block was given, saved as `splitProposal` in `review.json` and `report.json`, and shown as one line near the top of the review body (not collapsed) and under `Proposed split` in `report.md`.
- A longer one makes `concise` warn.
- With no summary the prompt, schema and command line are unchanged.

## The class line

- Every posted review (not the notice of a skipped one) carries one line under the `Reviewed ... effort` line that names the kind of pull request: `**Class:** <impact> · <scope>`.
- Two examples:
- `**Class:** maintenance · dependencies-only`
- ``**Class:** breaking (removes the `--foo` CLI flag) · source, tests``
- It changes no verdict, plan, label or effort, and it is not part of the `final-review` marker.
- When neither part is known there is no line.
- The scope comes from file paths alone, never from a model, the title, the labels or the description.
- `post` derives it from the pull request's whole file list (base to head, the list it already reads to place comments), so a hand-written `review.json` gets it too and a light follow-up still shows the scope of the whole pull request.
- Each changed file has one kind, from the same path classification as the rest of the reviewer, checked in this order: `agent direction` (`AGENTS.md`, `CLAUDE.md`, `REVIEW.md`, any `SKILL.md`, files under a `skills/**/references/` directory and under an `evals/` directory), `ci` (`.github/workflows/` and `.github/actions/`), `dependencies` (manifests and lockfiles), `tests`, `generated paths`, `docs`, `config`, and `source`.
- The line lists the distinct kinds, most files first and at most four.
- When every file is of one kind other than source it prints `test-only`, `docs-only`, `agent-direction-only`, `dependencies-only`, `generated-paths-only`, `ci-only` or `config-only` instead; an all-source change prints `source`.
- The impact is the verifier's judgment, one of `breaking`, `architectural`, `maintenance` or `unsure`, with a one-line basis (collapsed to one line, at most 160 characters).
- The defaults: breaking is a change that makes an existing caller, consumer, stored data or configuration stop working without a change on their side; architectural is a new dependency on a remote service or another repository, new persisted state or cache, a new process, queue or command family, or a change to how components are divided; maintenance is neither.
- The verifier looks at every effect of the diff, not only its findings: exit codes, allow or config entries that become unused, changed output fields.
- A non-breaking behavior change the description does not list is a `medium` congruence finding that asks the author to document it, never `high`; it does not block or hold by itself.
- An incompatible change, such as an exit code that goes from 0 to nonzero or an allow entry that becomes unused, is a [breaking change](#breaking-changes) and is rated by that rule.
- The verifier reads the reviewed repository's root `AGENTS.md` and any document it points to for these words; when they define them, those definitions win and the basis quotes the sentence used.
- A definition the pull request itself adds or changes does not count, so a change cannot reclassify itself.
- When the verifier cannot tell it answers `unsure` and says what it would need.
- Only a full review asks for it: the verifier prompt gets an Impact block and its output schema an optional `impact` object.
- A light review shows the scope alone.
- A hand-written `review.json` may set `impact` (`{ "kind": ..., "basis": ... }`) too; the verdict never reads it.
- It is saved as `impact` in `review.json` and `report.json` and shown under `Impact` in `report.md`.

## Follow-ups build on this machine's last review

- On a follow-up (a light review of the diff since the last reviewed commit, `plan.sinceSha` set), `review` also reads the most recent review of this pull request in the [tracker](tracker.md) whose reviewed commit is a strict ancestor of the head (or, after a rewrite of history, is the reviewed head `plan.sinceSha`), from the same context run as the other sections (the past-reviews section, which is never written to `review-context.md`).
- It keeps a structured form of it: the commit, date, mode, verdict, whether that review was posted (the saved data says nothing per finding), and its verified findings with severity, pillar, title and place, read from that run's `report.json`.
- A first review, a full review, a missing state directory, and a force-push that orphaned every earlier head get nothing, and the prompt is unchanged.
- If the newest such review's run directory or `report.json` is gone or unreadable, `report.md` says `Earlier review: not given to the verifier (...)` and the review goes on; no older review stands in.
- With one, the verifier prompt gets one more block (not instructions: earlier claims at an older commit).
- The re-review is additional: it reports only what is new since that commit or what the diff since it made wrong, does not repeat a finding that is still open in an unresolved thread of ours (the re-review step of the verifier already covers it), and reports a fixed one through `fixedThreadIds`, as before.
- No output field or schema changes.
- **Resolved blockers.** Any later review, full or follow-up, also gives the verifier each blocking finding of ours whose thread someone else resolved, unless `replies` settled or lowered it. One that a later review posted again is left to its newer thread. Resolving a thread is a claim, not proof: the verifier keeps the finding or drops it with a reason, and one it says nothing about stays. Lower severities are not carried, and neither is a resolved thread older than the newest 100.
- After the verifier, code enforces that rule on a follow-up: it drops each new `medium` or `low` finding in a file that did not change since the last review, as listed in `since.patch`. One anywhere in a changed file stays, since a push can make an unchanged line wrong.
- `blocking` and `high` findings stay wherever they are, and so do findings that confirm one the earlier review carried or that credit another reviewer's thread.
- The dropped findings are saved as `unchangedSinceLastReview` in `verifier.json`.
- If `since.patch` is missing or empty, nothing is dropped.
- A first review and a full review are unchanged.
- **After a rewrite** the reviewed head is no longer an ancestor. If the PR's own change differs, `sinceSha..head` includes unrelated base changes. To isolate the PR, `prepare` follows these steps.

1. Read the posted review's base tip from the tracked run's `context.json` on this machine. Treat a file overwritten by a later run of that head as missing.
2. Take the reviewed change from its fork point with that tip. Three-way merge it onto the new fork point with `git merge-tree --write-tree` (git 2.40 or newer).
3. Diff that tree against the head.

- The result is written as `since.patch` and `since/` (read as "what changed since the reviewed commit"), which the filter above also reads.

| Comparison                                                                        | Plan                                                                     |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Within ordinary follow-up thresholds (at most half the PR, `followUpSourceLines`) | Light follow-up with `plan.sinceRewritten`                               |
| Above either threshold or comparison unavailable                                  | Full review. `reasons` explains why and `problems` records git failures. |

- Comparison can fail on a conflict resolved during rebase, git older than 2.40, missing commits, a rename in the PR's own diff or a missing posted base (another machine posted or a held rerun overwrote the directory).
- Code the branch kept from a former base (a retarget) is new against the recorded base, so it is in the follow-up and counts toward the thresholds.
- A rename (or any change the rename-aware and the rename-unaware readings of the diff would count differently) is not read as a follow-up: the plan is full with "The rewritten push renames files", so the thresholds and the line filter agree.
- The follow-up does not review what came in from the base, which the `rebase-same-change` push does.
- The earlier review it reads is the posted review's head, not a newer held one.
- Saved evidence is offered only for a source that declares `paths` (see [evidence](configuration.md#evidence)).
- `review` reads the earlier run's `evidence.json`, lists with local `git diff` the paths changed between the commit each source ran against and the head, and keeps the `checked` sources none of whose `paths` changed.
- A missing sha, an `evidence.json` saved without a scope, an unknown scope or a git failure keeps nothing.
- When any are kept, the verifier prompt gets a second block after the earlier-review block, naming each source, the commit it ran against, its status and its saved queries and results (capped at the evidence result limit), and saying that this earlier evidence still applies because none of the paths it depends on changed and that it was gathered at that commit and has not been re-run, so where the current code contradicts it the code is right; the saved text is untrusted data.
- With no such source the block is absent and the earlier-review block says to establish again any evidence the review relies on.
- The evidence step runs on every follow-up by design: earlier evidence carries over to the verifier, and new evidence may still block or raise a question for the author.
- `report.json` records the offered sources as `earlierEvidence`, and `report.md` lists them.

## Progress and the cost ceiling

- `review` writes one line to stderr when each step starts and when it ends, and one when a step waits on a rate limit:

```text
code-reviewer: pillar.design claude:sonnet started
code-reviewer: pillar.design claude:sonnet waiting 5.0s on a rate limit
code-reviewer: pillar.design claude:sonnet done in 41.2s, $0.31
code-reviewer: verifier claude:opus failed in 9.8s: claude exited with 1
code-reviewer: pillar.design claude:sonnet not started, review stopped: cost ceiling reached ($1.02 of $1.00): pillar.design did not start, so no review was produced
```

- Progress lines show the harness and model that ran the step and omit the cost when it is unknown.
- Stdout still carries only the JSON summary, and the lines never reach a prompt or a command line.
- `--quiet` turns them off.
- `--max-cost USD`, or [`limits.maxCostUsd`](configuration.md#limits), is a circuit breaker for runaway runs.
- It is 25 US dollars unless set, well above the few dollars a normal review costs; raise it for very large pull requests.
- Once known spending reaches the ceiling, no further step starts and the review fails whole, never as a partial review.
- [API-equivalent estimates](configuration.md#models) count toward the ceiling. If any cost is unknown, the runner warns that the ceiling covers only known spending.
- Steps already running finish, so the total can exceed the ceiling.
- `review` prints the line above on stderr, then the JSON summary on stdout with `error` (`cost ceiling reached ($X of $Y)` and the step), `costCeilingReached: true` and `costUsd` (what the steps spent), and exits 1 like any failed review.
- No review is written for posting.

## Headless runs

- Each model attempt writes its output to a separate file under `transcripts/` in the run directory. A Codex attempt also keeps the last 1 MiB of its stderr there, as `*.stderr.log`.
- You can inspect a failed attempt even after a retry succeeds.
- Keep these files private because tool output can include repository contents.
- Claude and Codex event streams are read one event at a time.
- Codex supplies its answer separately through its last-message file.

- Every headless Claude run passes `--strict-mcp-config --setting-sources user` and `--settings '{"enabledPlugins":{...},"advisorModel":""}'` listing each enabled plugin, true only for the configured rule plugins (`rulePlugins`; by default `no-mistakes-rules`, `ratchet-workflows`, `ratchet-github`, `ratchet-backend` and `ratchet-code`, and none for `[]`).
- That keeps fixed context near 17k tokens instead of about 139k.
- Pillar runs also get a read-only `explorer` subagent and no other (Haiku by default, else the `small` tier's first Claude model), because Claude Code's built-in agent types are denied.
- The same flags apply to `bench`, where `--no-rules` sets every plugin false.
- The empty `advisorModel` clears the advisor from your Claude settings for this run.
- Concurrent pillars can hit the advisor’s rate limit even when Claude returns a successful result, so the runner cannot detect and retry those calls.
- A run that has a shell (select when checking SQL, the history pillar and the evidence run) or a web tool (see `references`) passes `--setting-sources ''` instead, so no settings file is loaded.
- User settings can allow commands of their own, or allow every sandboxed command, and either would widen the run's allow-list.
- Such a run can execute its listed prefixes and the read-only commands Claude Code always permits (`echo`, `ls`, `git log` and the like); a chained or substituted command is denied whole.
