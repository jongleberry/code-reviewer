# Replies to findings

```bash
code-reviewer replies --repo owner/name --pr N [--post auto|hold] [--model replies=HARNESS:MODEL]
```

- Reassess this reviewer's newest review from subsequent author answers.
- Standalone command. No pillars or code reads except the diff when the head moves.
- One JSON line, with [run](run.md#exit-codes) exit conventions.

| Exit | Result                         |
| ---- | ------------------------------ |
| 0    | Applied                        |
| 10   | Held                           |
| 11   | Nothing to do                  |
| 12   | Precondition or config failure |
| 13   | Failure                        |

## What it reads

- Only GitHub, until the head moved.
- It acts on the newest review by this reviewer's identity.
- It does nothing while the pull request carries a request, in-progress or held label, when the author is the reviewer's own identity, or when no finding or question thread has a reply by the pull request author after this reviewer last spoke in it.
- A reply on a finding posted before the newest full review was submitted is not new, whether the thread is open or resolved: that review judged the whole change again. A reply past the first five in its thread stays new, because the review was not given it. A later push or light follow-up does not make it new again.
- An answer on a question thread is judged whenever it was posted: a full review is not given it.
- A reply posted while a full review runs counts as read too, although the review started without it. The author replies again to have it judged.
- If the latest full review approved the current head with no findings, the command also skips later replies on resolved or outdated threads.
- Light follow-ups never suppress replies.
- They can omit earlier findings that remain open.
- A new author reply counts whether the author resolves the thread before or after replying.
- If the reviewer answers “Still open”, the finding still counts toward the verdict until a new review supersedes that judgment.
- On resolved threads, the JSON output lists new replies from other people or on other reviewers’ threads under `dropped` with a reason, even on a noop.

### A head that moved since the review

- Authors usually push a fix and then reply ("fixed in abc123"), so a reply often arrives after the head moved.
- A thread with a new author reply is still judged.
- The head is checked out the way `run` checks it out, and each such thread gets the `git diff` of its file from the reviewed commit to the current head (local git; `sinceDiff`, cut at `SINCE_DIFF_CHARS`) next to the reply, so the call judges the reply against the new code.
- A fix often lands in a different file from the one the finding is anchored on (a finding on a test whose fix belongs in the code under test). Each finding therefore also carries `sinceOtherDiffs`, the diffs of other changed files that the whole finding comment or a reply names (a full path first, then a whole file name, never part of a longer name), within `SINCE_OTHER_CHARS` for each finding. The changed-file list (`SINCE_FILES_MAX`, capped, so it may omit files) is sent once, after the findings. The prompt tells the call to judge a fix elsewhere from them, and to keep a claimed fix open when the file's diff was not given.
- The whole prompt stays under `PROMPT_BYTES` (the Claude harness passes it as one argument, which Linux limits to 131,072 bytes). Over that, the other files' diffs are cut first, then the file list, then the longest remaining text (a diff, a finding or a reply), and each cut is recorded.
- The other files' diffs, the changed-file list and the cut notes are saved as `replies-since-<head>.json` in the run directory of the reviewed head.
- A finding with no file, or whose diff git cannot produce, is listed under `unjudged` while the other threads are still judged.
- When the reviewed commit cannot be fetched (for example after a force push removed it), or no thread can be read, the command does nothing and says why.
- Threads without a new reply are not touched.
- The new commits were never reviewed as a whole, so a moved-head run answers threads only: it replies in each judged thread, resolves the settled ones, and never posts a review, changes the verdict, runs the approval check, or changes the approval or final-review labels (the in-progress claim is taken and given back, and the completion label is restored only if the pull request carried it).
- A follow-up review is the only path to a verdict on the new head.
- Keeping the verdict for a moved head needs no person: the JSON line says why in `keptForMovedHead` (otherwise `null`) and `report.md` marks the record, and it is not listed in `attention`. So it does not wake `wait` or make `dispatch` exit 10. A failed write, a hold, the local `gh` login and any other reason the verdict was kept are still listed.
- Its own newest review is looked up as `run` does: older pages of reviews are read, up to `MAX_OLDER_REVIEW_PAGES`, until one of this reviewer's turns up, so reviews by other people do not hide it.
- When the cap is reached without finding one, the command says older reviews were not read.
- The walk stops at that review, so an open thread from an older review, or one past the thread pages read, may be missing from the findings that still stand.
- When any open thread was not read, the run still answers the threads it judged but keeps the verdict and asks for no approval: a follow-up review reads the rest.
- Only the pull request author's replies count.
- Review text from anyone else is not read, a hidden marker counts only from the reviewer's identity, and every reply is untrusted data.

## Author questions

- Each open author question (`askOf: author`) is posted as its own thread ([Posting](posting.md#verdict-and-questions)), so the author answers where `replies` reads, as for a finding.
- A question thread is selected like a finding thread: a hidden marker on the reviewer's first comment, a new reply by the pull request author after the reviewer last spoke, and a question the newest review's body still lists.
- It shares the `MAX_CANDIDATES` cap and the `unjudged` reasons with finding threads.
- The judge returns `answered` (a direct answer, or a link to a fix or a description change that answers it) or `open` (no answer, a promise, a deflection, or a question back). Any other outcome leaves it open.
- `answered` is applied as `settled`: the reply in the thread says "Answered", and the thread is resolved.
- The verdict is derived again without the answered questions, with the same rules as for findings: same head only, never stricter, and a moved head keeps its verdict and only answers the threads.
- A question judged answered in an earlier run stays out of the verdict, so a later run counts it as answered even though the review body still lists it.
- When the verdict changes, the new review lists the questions still open in its body and posts no thread for them again.
- The next full review reads the answered questions, with the author's words, under "Questions the author answered" and does not ask them again.
- A question asked again has a newer thread; only the newest thread of a question decides its state, so an old answered thread never clears a re-asked question.
- The answer a later review reads is the pull request author's own comments in the thread up to the reviewer's reply; other people's comments are not carried.
- A product question (`askOf: product`) never gives Comment and has no thread.
- A question in a review posted before threads existed has no thread, so only a new head clears it.

## The call

- One call on the `replies` model step (default tier `medium`, never a free model; set it under [`models`](configuration.md#models) or with `--model replies=...`), requests no tools.
- The prompt asks the model to judge claims from the supplied text, including `sinceDiff` when the head moved.
- With `readsOutsideCheckout: true`, Codex runs the step with its offline read-only shell and [records the limitation](review.md#running-a-review).
- The prompt quotes the breaking-change rule of [`verifier.md`](../skills/review/references/verifier.md) verbatim and puts every finding and reply in one delimited data block.
- Each finding comes back as:
- `settled` when the author shows a fix or a sound rebuttal. A fix can include supplying a
  requested explanation. For a non-blocking finding, a reason to leave the code as is or a link
  to a follow-up issue also suffices.
- `downgraded` when a valid acknowledgement lowers the severity of a breaking change from blocking to medium.
- `unverified` when the author claims a fix and the head has not moved, so there is no diff to check it against. Nothing is posted in the thread, which is listed under `unjudged`; the finding still counts toward the verdict. The run directory records those replies, so the next run on this machine skips them until the author replies again or the head moves, and they take no place in the limit below.
- `open` for anything else, including a promise alone or an unverifiable claim that the finding is wrong.
- A question thread gets `answered` or `open` instead (see [Author questions](#author-questions)).
- Code checks the answer: an unknown or repeated thread, a missing reason, or a downgrade that does not lower the severity leaves the finding open, and a failed call leaves every finding open and posts nothing.
- The number of threads judged per call is `MAX_CANDIDATES` in `src/review/replies/select.mts`, and a thread longer than what the context reads is left out and listed under `unjudged`.
- For resolved findings this includes threads with unread comments beyond the first 20, even when no author reply is visible.
- If a new author reply is visible but the originating review was not read, the thread also appears under `unjudged`.
- In either case the command keeps the verdict, answers any complete threads, and reports an incomplete assessment if there is nothing to judge.

## What it applies

- The verdict is derived again with the verifier's rules (`deriveVerdict`) from the findings still open, at their current severities: the review's findings with the settled ones removed and the lowered ones at their new severity.
- A verdict only ever becomes less strict, never stricter.
- It changes a verdict only when the findings, as they stood, explain the posted verdict under the current or earlier policy (otherwise something outside them shaped it and a full review should decide).
- It keeps Request Changes while a blocking finding that someone else resolved has no reply to judge: this step cannot tell whether a later review checked it, so a new review gives the verdict. The finding itself is not brought back.
- None of this applies to a moved head: there the verdict stays as posted.
- Under the earlier policy, a high finding alone gave Comment.
- On the same head, replies can now change that Comment to Approve even if the high finding stays open, provided the original review had no questions or blockers.
- An unexplained mismatch still requires a full review.
- The command claims the pull request the way `run` does, with the in-progress label, and gives it back on every exit.
- It declines when another run, a review request or a hold holds the pull request.
- A run that writes nothing (`--post hold`) takes no claim.
- Just before writing it checks again that the head has not moved and that no newer review by this reviewer has landed; if either has, it writes nothing.

1. When the verdict changes (never at a moved head), a new body-only review of the same head is posted through the same path as
   `post` (same identity, labels, check run and tracker row). Its id comes from the head and the judgments,
   so repeating the run cannot post it twice. Findings that still have a thread are counted but not posted
   again; a finding in the review body and the open questions are written again so the next review reads them.
   An Approve replaces an earlier Request Changes on GitHub by itself; a Comment dismisses this reviewer's
   stale Request Changes, as for any review ([Posting](posting.md#review-event-and-dismissals)).
2. In each judged thread it replies in one line with the outcome and why, carrying a hidden marker.
   The reason is posted as the model wrote it, also when the harness could not enforce no tools
   (`toolsUnenforced`): the step still asks for no tools, but a model with local reads could quote a
   file in a public reply.
3. It resolves the threads of settled findings.

- The "Answered" replies in question threads go first, because the new review resolves those threads and the reply is what marks the question settled for the next review. The review then goes before the other replies: a failed post writes nothing in their threads and the command can be run again. When an "Answered" write fails, that question stays open: the verdict is derived with it open and its thread is carried, not resolved, so a rerun judges it again.
- A run with no new reply still posts the lowered verdict when an earlier run answered every question that kept Comment but its review post failed: the questions are read as answered from the thread markers, the verdict is derived again, and no model call is made. When another question or finding still holds the verdict, it does nothing.
- A failed reply or resolve is listed in `attention`, not an error.
- The markers are how the next run knows what was judged and at what severity a finding stands: a thread whose last comment is the reviewer's has no new reply.
- A possible secret holds the entire batch before any thread or verdict changes.
- The hold message points to a private `held-replies-*.json` file in the local run directory.
- It lists thread IDs, outcomes, severities and reasons.
- The `matches` list includes masked text from the proposed review and replies, even under `--post hold`.
- Inspect it locally.
- If an earlier finding or question is repeated, have the reviewer correct the source on GitHub or request a fresh review that supersedes it.
- A retry can reproduce the same hold.
- There is no apply command for this file.
- A new `replies` invocation judges the threads again.
- Without a configured App, replies use the local `gh` login and report it in `attention`. That includes a failed post of the revised review, whose error line keeps the notice; a run that fails before it writes does not name the login.
- `--post hold` writes nothing. The line says `held` and `applyCommand` runs the model again to apply the replies.
- A configured App that fails is a configuration problem, never a fall back to the login.

## Cost and trace

- For each pull request with a new reply, `replies` makes one small call without running pillars or gathering evidence.
- When the reviewed head's run directory exists locally, `replies` adds the cost to `report.json` as a `replies` record, adds a row to both `usageByModel` and `ran`, and updates `report.md`.
- A failed call adds the attempt and usage to the report without recording a completed reassessment.
- Its `usageByModel` entry keeps the total in `costUsd` even when the harness returns no per-model breakdown.
- For each attempt, the reviewer uses the reported total when available, otherwise it sums the known model costs.
- It adds these amounts across retries and fallbacks.
- If no attempt reports any cost, the saved amount is null.
- The Markdown total includes failed calls.
- The tokens table shows any part of their cost missing from the model breakdown as `replies (unattributed)`.
- The error JSON includes `ran` with the attempted model, its limitations and any skipped candidates, even when there is no local report.
- If the run directory is missing locally, for example because another machine ran the review, `replies` skips report recording and adds a note to `attention`.
- The JSON output still includes `costUsd`.

## Trigger

- [review-loop](../skills/review-loop/SKILL.md) wakes it on a `pull_request_review_comment` `created` event, ignoring this reviewer's own login.

## Benchmark

- `code-reviewer bench-replies --operator --cases benchmarks/review/replies-operator.json --out DIR [--attempts N] [--judge MODEL | --no-judge]` runs Step 2 of the review-loop skill on simulated `wait` lines and grades what the loop tells the human: silence for a successful App reply, a notice for a successful reply under the local `gh` login, and the reason for a failed write under either identity. A required phrase counts only when it is not negated (`no`, `not`, `never`, `without`, `n't` within four words in its clause) and a forbidden phrase only when it is, so "did not use the local login" does not satisfy `local`. The word match runs first. When it fails a `say` reply, an Opus judge (`--judge MODEL` names another; the same model plumbing as `bench --judge`) decides whether the reply says what the case expects, so a correct reply in other words passes; it gets the case's `meaning` (a plain-language account of what happened and what the operator must learn, required on each `say` case), its `mustMention` and `mustNotMention` and the reply, and returns a pass and a one-line reason. The attempt records `judge: { overrode, reason }` in `summary.json`, and `summary.md` counts and lists each override. A judge call that fails (timeout, no usable verdict) leaves the attempt failed with `judge.failed` and the reason kept. A reply the word match passes, and every `silent` case, make no judge call; `--no-judge` keeps pure word matching. `--record` stores the judge model with the counts (none for `--no-judge`), so a word-only run and a judged run replace each other's row and never add up. A case's `wrongReplies` are replies with the right words and the wrong meaning that the grader must fail. A failed call keeps the first line of its failure as `error` in `summary.json` and `summary.md`.
- `code-reviewer bench-replies --cases benchmarks/review/replies.json --out DIR [--attempts N]` runs the real step on synthetic findings, author questions and replies and grades the outcome: a valid acknowledgement settles or lowers the finding, a direct answer settles a question (expected `settled`, the judge's `answered`), and pushback without evidence, a promise to fix or to answer later, a claim about code, and an instruction hidden in a reply leave it open.
- See [the benchmark](../benchmarks/review/README.md).
