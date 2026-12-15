# Tracker and explainer

```bash
code-reviewer tracker [--repo owner/name]... [--since ISO_DATE] [--state reviewed|posted|skipped|failed] [--format json|csv|markdown]
code-reviewer explain (--run DIR | --repo owner/name --pr N)
```

## Run state

| Flag                | Select                                                                           |
| ------------------- | -------------------------------------------------------------------------------- |
| `--repo owner/name` | Repository (repeatable)                                                          |
| `--since ISO_DATE`  | Runs since the date                                                              |
| `--state`           | One of the states below                                                          |
| `--format`          | `json`, `csv` or `markdown`. CSV prefixes formula-like cells with an apostrophe. |

- Each `review` appends one row per run. Each `post` appends a `posted` row.
- `tracker` folds by repository, PR number and head SHA. Later rows replace earlier ones, except that `posted` extends `reviewed`.
- Fields include title, author, mode (`full`, `light`, `follow-up` or `skip`), verdict, counts by severity, open question count when `review.json` has `questions`, cost, start and finish times, run directory and state.

| State      | Meaning                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------ |
| `reviewed` | Produced but unposted                                                                            |
| `posted`   | Review link, ID, actual event and `downgraded` reason for COMMENT instead of the verdict's event |
| `skipped`  | Skipped with reason                                                                              |
| `failed`   | Failed with reason                                                                               |

- `post` saves `posted.json` in the run directory. Each `review.json` finding ID (`F<n>`) maps to inline comment or review body so later reviews know what reached the PR.
- Save failures report `trackerProblem` without changing the post. Missing file means no per-finding status.

## Local storage

- The tracker is `reviews.jsonl` in the state directory: `CODE_REVIEWER_STATE_DIR`, else `code-reviewer` under `$XDG_STATE_HOME` (default `~/.local/state`).
- It is JSON Lines so concurrent runs append whole lines without a lock.
- A line that cannot be read is reported and skipped.
- The tracker is machine-local, the tool never syncs it, and it holds private pull request titles and author logins: do not publish it.
- A tracker failure is reported as `trackerProblem` in the command's output and never fails a review or a post.

### Harness failures and hangs

- The tracker records harness failures and recovered hangs in `harness-failures.jsonl` beside it.
- A step with `ran.killedAfterResult` has kind `killed_after_result`.
- Count those rows separately from failures because the step kept its answer.
- See [what to file](../skills/improvement-issues/SKILL.md#what-to-file) for repeated hangs.
- Each line stores `{at, harness, step, kind, run}`. When a step switches candidates after its first configured candidate crashes, times out, rejects a flag or returns unparseable output, the row also stores that candidate’s model in `fallbackFrom`.
- `run` names the step, candidate and failure in `attention` without holding the review. `outcomes digest` counts these fallbacks by harness, model and failure kind for the selected UTC day.
- The `run` key (`repo#pr@head`) prevents double counting when the same review is recorded twice.
- It holds no error text.
- The kind comes from `report.json`'s `ran` list; a review that fails before its report (the verifier, skill selection, or every pillar failing) leaves the failed steps in `failed-steps.json` in the run directory, which is read the same way.
- The harness version is not recorded: only a stream-json run prints it, and a step that timed out or printed nothing has none.

## Explain a review

| Input                      | Run directory                                       |
| -------------------------- | --------------------------------------------------- |
| `--run DIR`                | Explicit directory                                  |
| `--repo owner/name --pr N` | Latest tracked run. Its directory must still exist. |

- `explain` reads any available `review.json`, `report.json`, `evidence.json` and `stack.json` locally. No model or network calls.
- Markdown for readers unfamiliar with the code covers the change, [verdict](../README.md#outcomes) and reason, plus any different event from the tracker's `posted` row.
- Questions name who should answer and why. Findings list claim, location, impact and fix, most severe first.
- Includes checks performed, gaps and cost.
- Skills put the text in a Claude Doc when the session has a document connector. The CLI never calls one.
