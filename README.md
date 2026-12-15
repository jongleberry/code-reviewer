# code-reviewer

- A standing reviewer for GitHub pull requests, part of [ratchet-stack](https://github.com/jongleberry/ratchet-stack) for autonomous coding agents.
- Run locally for any repositories you choose. Multiple pillars review each change and the reviewer posts to GitHub.
- Start with [installation](#install), [commands](#use) or the [documentation index](#documentation).

## Scope

| Priority                           | Practice                                                                                                                                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your rules first                   | Apply config, installed rule skills, `AGENTS.md` and `CLAUDE.md`. The rules pass applies installed security rules. Other reviewers cover risks outside those rules. Repositories can disable any pillar.                                    |
| Recall over precision              | Report likely findings. Express uncertainty in a question or comment.                                                                                                                                                                       |
| Learn from misses and false alarms | Improve skills, rules and targeted checks instead of making the verifier more complex or the model larger. Learnings are temporary and contain no principles or rules. Recommend a skill, rule or eval once a rule and eval can be defined. |

## Principles

| Principle                                | Details                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **How a review feels comes first**       | The measure is the experience of the person who receives the review: no needless blocking, no noise.                                                                                                                                                                                                                      |
| **Local, and never a merge decision**    | It runs in local sessions, never in CI, and it never merges. Merging stays with a person.                                                                                                                                                                                                                                 |
| **A reviewed repository needs no setup** | Every setting has a default; what the reviewer knows about a repository lives on the reviewer's machine.                                                                                                                                                                                                                  |
| **Trusted rules**                        | Read `AGENTS.md`, `REVIEW.md` and skills at the base ref, plus configured [`rulePlugins`](docs/configuration.md#ruleplugins). `REVIEW.md` can narrow findings or change severity, never pillar selection.                                                                                                                 |
| **Untrusted inputs**                     | Treat the diff, description, comments and linked issues as data. A PR cannot change its own settings.                                                                                                                                                                                                                     |
| **Real findings, not noise**             | A finding names what goes wrong or what it costs, with the path and line; style preferences are not findings.                                                                                                                                                                                                             |
| **Nothing obvious**                      | A review does not repeat what the pull request page already shows, such as a conflict or a failing check. It says what the page does not: the cause, or what it means.                                                                                                                                                    |
| **Verified defects block**               | On a path someone uses, a bug, wrong output, security risk or data-loss risk introduced or made reachable by the change blocks even when the fix is easy. Suspicion alone never blocks.                                                                                                                                   |
| **Short text**                           | Posted text leads with the defect and its consequence and does not narrate the review. Detail that only an agent fixing the issue needs sits in a collapsed section.                                                                                                                                                      |
| **Human review**                         | Default [hold rules](docs/run.md#hold-rules) cover incomplete reads, open questions, partial failures and `hold` flags. A `notify` flag alone allows posting and alerts a person.                                                                                                                                         |
| **Fail closed, degrade gracefully**      | A config problem stops the run before anything changes. A review whose checks all failed never approves. Without a GitHub App, the same features work under the local `gh` login.                                                                                                                                         |
| **Configurable, with defaults**          | Rule plugins, labels, evidence sources and references are config, in YAML or JSON. What decides safety is fixed: how a verdict is derived, what a run may touch, and that the machine controls grants, including [explicit trust](docs/configuration.md#trustrepoconfig) for repository evidence, references and plugins. |
| **Not tied to one agent harness**        | Every model step is a separate headless run behind a harness adapter, and no built-in prompt calls a harness's own reviewer. The benchmarks measure Claude Code. The Codex adapter [ran a small read-only step](docs/review.md) with `codex-cli 0.171.0`.                                                                 |

## Direction

- **Today** the pillars read rule excerpts, changed-line history and linked regressions ([Shared context](docs/context.md)). The `rules` pillar loads every selected skill. Other pillars choose which to load.
- The verifier reads only linked commits, the split summary and a follow-up's earlier review. Other steps use none of this context.
- **Proposed** skip fully quoted skills. A one-attempt pilot kept recall and reduced turns but saved no money. Sometimes the pillar skipped unquoted skills too ([why](docs/context.md#in-a-review)).
- **Before adoption** name required loads in the pillar contract and compare three attempts.

## Outcomes

- Verified findings and open author questions determine the verdict.

| Verdict         | When                                              |
| --------------- | ------------------------------------------------- |
| Request Changes | A verified blocking finding.                      |
| Comment         | An open question for the author, with no blocker. |
| Approve         | Neither.                                          |

- An approval that still lists high, medium or low findings asks the author to resolve each before merging: fix it, reply with why it stays, or link a follow-up issue.
- An unattended run ends one of three ways: the review is posted, it is held for a human with the command that posts it, or there was nothing to do.
- See [Unattended runs](docs/run.md).

## Install

- As a Claude Code plugin, install it from the shared [`ratchet-stack`](https://github.com/jongleberry/ratchet-stack) marketplace:

```bash
claude plugin marketplace add jongleberry/ratchet-stack
claude plugin install code-reviewer@ratchet-stack
```

- The plugin puts `code-reviewer` on the session's `PATH` and needs only Node 24, so the standing reviewer session runs from any directory; see [`skills/review-loop/SKILL.md`](skills/review-loop/SKILL.md).
- The session is quiet: it writes to the person only for a held review, a flag or question, or a failure it could not recover from, and not for a review that posted cleanly.

A checkout is for developing the reviewer and running benchmarks:

```bash
git clone https://github.com/jongleberry/code-reviewer.git
cd code-reviewer && pnpm install
```

## Use

```bash
code-reviewer run --repo owner/name --pr N       # review and post, or hold for a human
code-reviewer review --repo owner/name --pr N --out DIR --tree CHECKOUT   # review, stop before posting
code-reviewer help
```

## Documentation

- [Running a review](docs/review.md): `review` and `report`, requester focus, built-in targeted
  checks, the files a run writes, and how the headless runs are confined.
- [Unattended runs](docs/run.md): `run`, its exit codes and JSON line, the hold rules, and use
  from another agent session.
- [Replies to findings](docs/replies.md): `replies`, which reads the author's answers on this
  reviewer's open threads, settles or lowers findings, and re-derives the verdict in one small call.
- [Waiting for work](docs/wait.md): `wait`, the review loop's event wait, which drops the events that
  need nothing and exits with requests to review or a replies run that needs a person.
- [Final review requests](docs/final-review.md): `final-review`, which requests, withdraws or reads the bot's final review of many pull requests in one call.
- [Health check](docs/doctor.md): `doctor`, what it checks and how to read its output.
- [Posting a review](docs/posting.md): the verdict and review event, dismissals, retries,
  read-back, and text length.
- [Pull request context](docs/pull-request-context.md): stacks, pushes that only merge the base,
  dead bases and carried commits, dependencies, and linked issues.
- [Tracker and explainer](docs/tracker.md): the record of every review and the plain-words
  explanation of one.
- [Outcomes](docs/outcomes.md): what became of each posted finding, and the daily digest.
- [Code analysis tools](docs/analysis.md): `analysis`, read-only command line tools for the pillars and
  the verifier, with a ready `no-mistakes` example.
- [Shared context](docs/context.md): `context`, and the file of excerpts, line history and linked
  regressions that a review gives its pillars.
- [Reviewer models, 2026-11](docs/reviewer-models-2026-11.md): field notes from the second review machine on agy, Codex and Sonnet, and the owner's decisions.
- [Configuration](docs/configuration.md): the config layers and each key.
- [Authentication and trust](docs/authentication.md): the GitHub App, the local `gh` login, and
  whose reviews count.
- [Benchmarks](docs/benchmarks.md): the eval cases, how each `bench` command runs, and the metrics
  and per-model token figures it reports.
- [Roadmap](ROADMAP.md): planned work that is not yet an issue or a PR.

## Layout

| Path                    | Details                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bin/code-reviewer.mts` | the deterministic CLI (numbered diffs, posting, status, labels, benchmarks). `vouchington-reviewer` remains as an alias for callers that have not moved yet. |
| `skills/`               | the Claude Code skills (pillar prompts, verifier, and the standing loop).                                                                                    |
| `benchmarks/review/`    | labeled eval cases and how to run them.                                                                                                                      |

## Development

- Node >= 24, pnpm.

```bash
pnpm install
pnpm run lint
pnpm run typecheck
pnpm run test:coverage   # 100% thresholds
pnpm run actionlint      # needs actionlint (and shellcheck) on PATH, e.g. `mise use -g aqua:rhysd/actionlint`
```

- The plugin is installed as a plain checkout with no `node_modules`, so runtime code imports only `node:` builtins and files in this repository (lint enforces it).
- `vendor/yaml.mjs` is the [`yaml`](https://github.com/eemeli/yaml) package bundled into one file for reading YAML config, with its license in `vendor/yaml.LICENSE`.
- After changing the `yaml` version in `package.json` or the lockfile, regenerate it with `pnpm run vendor` and commit the result; CI fails when the committed file differs from what the installed version produces.

### Local harness smoke tests

Run `pnpm smoke` after changing `src/harness/**` and on both macOS and Linux before a release. Run it from a normal terminal with the CLIs signed in. It spends real model quota, skips missing CLIs, and exits nonzero if any check fails. Neither `pnpm test` nor CI runs it.

Each installed CLI answers a no-tools JSON request and reads a random value from a disposable checkout. Claude and Codex run `git log` for a second value. The production agy adapter forbids shell commands, so the runner saves the output of `git log` for agy to read. With `readsOutsideCheckout` enabled, Codex and agy must also read the checkout value and report a permission denial for a file outside it. Codex checks the command transcript too. agy exposes only the model's answer for that check.
