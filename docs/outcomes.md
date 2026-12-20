# Outcomes

```bash
code-reviewer outcomes (--repo owner/name... | --owner LOGIN) [--pr N] [--since DAYS] [--clones DIR]
code-reviewer outcomes digest [--day YYYY-MM-DD] [--out DIR]
```

Track what happened to posted findings. GitHub access is read-only.

| Flag                                   | Scope                                                          |
| -------------------------------------- | -------------------------------------------------------------- |
| `--repo owner/name` or `--owner LOGIN` | Listed repositories or one owner                               |
| `--pr N`                               | One pull request                                               |
| `--since DAYS`                         | [Tracker](tracker.md) reviews marked `posted`, default 30 days |
| `--clones DIR`                         | Local clones                                                   |
| Digest `--day YYYY-MM-DD`              | Default today in UTC                                           |
| Digest `--out DIR`                     | Default state directory                                        |

### Read limits

- Read each PR once. Fetch reviews and review threads together in one GraphQL call.
  Request more pages only for the connection that needs them, up to 5 pages each.
- Read at most 50 PRs per run. Prioritize unread PRs, then least recently read, then newest activity. Repeated runs work through the backlog.
- `outcomes-checked.json` in the state directory records each pull request's last read, its state then (`UNREAD` when the read failed, so it waits behind the others next time), and the oldest review that read covered.
- A pull request that was merged or closed at its last read, with no review posted since and none older than that read covered (a wider `--since` reaches older ones), is settled and is not read again (`settled` counts them). stderr says how many more were not checked, and a pull request cut short by the page bound is named there too.
- A pull request that cannot be read is reported and skipped.
- A pull request read as merged or closed also has its branch notes settled in the [learnings](configuration.md#learnings) service, when the machine configures one: the reviewer's own notes are promoted to the default branch after a merge into the default branch (a stacked pull request merged into its parent keeps its notes on the branch), or archived after a close without merge. The summary counts `promoted` and `archived`. A failure is a warning, and the pull request waits behind the others and is read again until its notes are settled.
- Use [standard authentication](authentication.md).

### Repository moves

- A tracker row keeps the repository name it was recorded under.
- When the App reports that GitHub moved that repository ([authentication](authentication.md)), `outcomes` reads its pull requests under the new name for the rest of the run, and says so once on stderr.
- `outcomes --repo` with the recorded name passes the App check when the App covers the new name.
- Outcome rows and keys keep the recorded name, so they match rows stored before the move.
- A clone whose origin still has the old name (GitHub redirects it) is used when none has the new one.
- A moved private repository cannot be recognized, so its pull requests are still reported as unread.

## Outcome classes

| Outcome     | Meaning                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `rejected`  | Someone reacted thumbs-down to the comment, or to the review body (then every finding of that review). Wins over every other class. |
| `dismissed` | The review was dismissed.                                                                                                           |
| `fixed`     | The thread is resolved or outdated, and a later commit changed the commented lines, or a reply cites one that changed the file.     |
| `disputed`  | The thread ends on a reply from someone other than the reviewer, and it is not `fixed`.                                             |
| `resolved`  | Resolved with no code change and no reply. Not counted as wrong.                                                                    |
| `open`      | Unresolved on an open pull request.                                                                                                 |
| `ignored`   | The pull request merged or closed with the thread untouched. Reported, never counted as wrong.                                      |

- A finding with no inline thread (posted in the review body) has no thread signals: its outcome comes from the review alone (`rejected`, `dismissed`, `open`, or `ignored` once the pull request is closed).
- "A later commit changed the commented lines" is answered from the local clone when one is found (`--clones DIR`, else `CODE_REVIEWER_CLONE_ROOT`) with `git diff` of the file, taken literally, from the comment's commit to the pull request head, so the old side is numbered where the thread's lines are, even after a rebase.
- A head that rewound behind the comment's commit changed nothing.
- A thread on deleted lines (the diff's left side) is numbered in the base, so its diff runs from where the comment's commit and the head meet.
- A file gone at the head, binary or empty files included, that git sees renamed (`-M`) is followed to its new name, and a rename with no edit or binary change changes nothing; a file deleted outright counts as changed.
- The compare API, used without a clone, can only compare from the merge base, so a rebased pull request is read less exactly there; it matches a renamed file by its old name (`previous_filename`).
- Unchanged context lines (the API sends three around each change) and lines inserted next to the thread do not count; lines inserted between two of its lines do.
- When the clone lacks either commit (an earlier head a force-push replaced, say), they are fetched into it by SHA, once per run, with no tags, no submodule refs and no `FETCH_HEAD`, and git is asked again.
- The diff ignores textconv and inter-hunk context settings.
- Each git call of `outcomes` is killed after two minutes, and after a fetch is killed the run fetches nothing more into that clone.
- Without a clone, or when the fetch fails (stderr says so), the compare API answers instead; each compare is read once per run, however many threads share it.
- A compare lists at most 300 files: a file missing from one that long is not taken as unchanged.
- If neither can say, the finding is not called `fixed` and stderr says so.
- A fix often lands elsewhere in the file than the commented lines, and the author replies instead of leaving the thread to go outdated.
- So a resolved or outdated thread is also `fixed` when a reply by someone other than the reviewer names a commit (a hex word of 7 to 40 characters, at most 5 per thread) that is on the pull request after the commit the comment was made on and changed the commented file, from `git log` in the clone, else the compare and commit APIs.
- The words of the reply are never read: the cited commit has to exist, come later and touch the file.
- A reply that cites no such commit, or a thread that is neither resolved nor outdated, stays `disputed`.

## Rows

- One JSON line per finding in `outcomes.jsonl`, in the state directory beside `reviews.jsonl`.
- Re-running replaces rows by their `key` (`repo#pr/reviewId/commentId`, or `.../body/N` for a body finding), writes the file atomically, and never duplicates.
- A collecting `outcomes` run (not `outcomes digest`) holds the state directory's `outcomes-sweep.running` marker, so two runs, or a run and the daily [sweep](wait.md#daily-outcomes-sweep), never rewrite the store at the same time: one that finds the marker held stops before any work and says when the holder started.
- Fields: `repo`, `pr`, `reviewId`, `head`, `key`, `pillar`, `severity`, `rule`, `title`, `path`, `url`, `origin`, `check`, `outcome`, `reactions`, `checkedAt`.
- `severity`, `pillar` and `title` are read from the posted comment, after the note a comment snapped to another line starts with; `rule` is the first `plugin:skill` the comment writes in backticks, else null.
- `origin` is the step that produced the finding, `pillar` or `verifier` (one the verifier added that confirms no pillar's finding, `sources: []`).
- It is joined from the review's run directory, which the tracker row names: the finding in `verifier.json` with the same title, compared without backticks as the review body posts it.
- The path is not compared, because placement can move a comment to a renamed file.
- It is null when the row has no run directory, the file is missing (another machine, or a cleaned run directory), or no single finding matches; rows saved before it was recorded lack it.
- `check` is the targeted check that raised the finding, as the check's focus entry in `report.json` names it in its `origin` (anything but `requester`), or null.
- The review writes it to `checks` in `verifier.json`, aligned with `findings`: the check whose focus call raised an input finding the posted finding confirms (`sources`).
- It is joined by title like `origin`, and is null for a finding no targeted check raised, one two different checks raised, or a row with no run directory or run file; rows and runs saved before it was recorded lack it.
- Count a check's findings per outcome with the digest's "By check" table, or `jq -s 'map(select(.check != null)) | group_by(.check)[] | {check: .[0].check, byOutcome: (group_by(.outcome) | map({(.[0].outcome): length}) | add)}' outcomes.jsonl`.
- `reactions` has `finding` (the comment) and `review` (the review body), each with `up`, `down`, and `other`, a count by GitHub's reaction name kept raw.
- Like the tracker, the file is machine-local and holds finding titles and paths: do not publish it.
- The command prints one JSON line on stdout (`pulls`, `findings`, `stored`, `notChecked`, `behind` (those of them with no successful read this UTC day that covered all their reviews), `settled`, `unread` (the pull requests whose read failed, as `repo#pr: reason`), `warnings` (the problems that did not stop the run), `byOutcome`); the problems and the "N more pull requests not checked" line also go to stderr.

## Digest

- `outcomes digest` writes `outcomes-DAY.md` using the output options above.
- It is built from every stored row, with no network call and no model: totals by outcome, pillar, origin (an unknown origin counted as `unknown`), check (findings from no targeted check left out), severity and rule skill; the `rejected` and `disputed` findings as title, path and link; and Proposals from fixed rules.
- A pillar or rule with at least 3 findings, at least half of them rejected or disputed, is listed as "review this".
- A rule with at least 3 fixed findings and none rejected is listed as "working".
- The thresholds are `PROPOSAL_MIN_FINDINGS`, `PROPOSAL_BAD_SHARE` and `WORKING_MIN_FIXED` in `src/outcomes/propose.mts`.
- The digest holds no code.
- [`code-reviewer wait`](wait.md#daily-outcomes-sweep) runs `outcomes --owner` and then `outcomes digest` once per UTC day for each owner it polls, and [`doctor`](doctor.md) warns when the last sweep is older than a day.
- The standing [review loop](../skills/review-loop/SKILL.md) reads the digest and triages it.
- With a document connector it puts the digest in its session document; otherwise the local file is the record.
- Nothing in the digest is acted on without the owner.
