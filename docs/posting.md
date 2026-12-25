# Posting a review

- `code-reviewer post` sends the review from `review` or `run`.
- Like [`run`](run.md#the-json-line), it writes one compact JSON line to stdout.

## Possible secrets

- Before the first write, the reviewer checks every rendered part, inline comment and thread answer.
- The replies command also checks every reply before changing a verdict or resolving threads.
- A skip checks both the shortened notice and the full reason before posting.
- The GitHub writer checks the final review and reply text, App check title and summary, or the 140-character commit status description.
- A match prevents that write.
- If a posted review link matches, the check reports the verdict without links so it can finish.
- The local explainer masks matches after combining the report and its inspection sections.
- A credential pattern or a token of at least 32 characters with at least 4.5 bits of entropy per character holds the batch for inspection.
- An `sk-`, `sk_live_` or similar key prefix counts only when no letter or digit comes before it, so `task-` does not match.
- The entropy check ignores a translation key: a camelCase name, an underscore and eight lowercase hex digits. Credential patterns still apply to it.
- The entropy check also ignores a complete `https://github.com/` link to an Actions run, attempt or job, a pull request (or its files or one commit), an issue or a commit, with or without GitHub's numeric comment, review or step fragment.
- The owner and repository names in such a link are still checked, each on its own. A link with anything else attached, such as more path or a query string, is checked whole. Credential patterns still apply to every link.
- `run` sets the held label.
- Manual `post` refuses the same text until you remove the suspected secret.
- These heuristics can miss secrets and flag random identifiers.
- Inspect local review files privately.
- For reviews and replies, the entropy check ignores an exact match for a changed filename or a file in the locally available head commit.
- A line reference such as `:12` or `#L12` is ignored when comparing paths.
- Credential patterns still apply inside filenames.
- When a review is held, `run` saves the head SHA and repository-relative paths in `review-paths.json` beside `review.json`.
- This lets `post` check the same paths after the temporary checkout is gone.
- If the SHA differs or the path list is invalid, only the current changed files qualify.

## Verdict and questions

- The verdict is derived, never chosen, top-down: a verified `blocking` finding gives Request Changes; otherwise an open question for the author gives Comment.
- All other reviews get Approve, including those with high, medium or low findings or questions for product.
- A failed pillar is listed as skipped and changes none of this, and a review where every pillar failed fails instead.
- The verifier may return `questions` (`question`, `askOf` `author` or `product`, and a required `why`: what the answer changes).
- A question is for something the code and context cannot settle, not a softened finding and not a request to explain code.
- Questions appear in `report.md` and under a "Questions" heading in the posted review body, and the next review of the pull request reads them as context so an answered one is not asked again.
- Each author question (`askOf: author`) is also posted as its own review thread, so the author can answer it where [`replies`](replies.md#author-questions) reads and a reply gets a re-check.
- The thread's first comment carries the hidden marker `<!-- final-review-question -->`, which tells it from a finding.
- A question has no file, so its thread sits on the first commentable line (right side) of the first changed file that has one, in the order the files are listed. A finding with no diff line goes in the body instead, but a question needs a thread to be answered in.
- With no changed file that has a diff, the question stays in the body only.
- Once a new review is confirmed, `post` resolves this reviewer's earlier open question threads that the review asks again (it opens a new thread) or no longer asks, because a stale thread would block a merge that requires resolved conversations. A question a `replies` review only carries forward keeps its thread. A first review of this reviewer reads nothing. A failure is reported as `staleQuestions.problem`, never as a failed post.
- `outcomes` does not count a question thread as a finding.
- A product question gets no thread, and a review that `replies` writes again lists the open questions in its body without new threads.
- When the verdict is Comment, the body says why in one line: "Comment because of N open questions for the author. A reply in each question's thread gets a re-check."
- `post` recomputes the verdict from the findings and questions; a `verdict` field in `review.json` that disagrees fails the review.
- `flags` do not enter the verdict or the posted body (see [Flags](review.md#flags)).

## Review event and dismissals

- A verdict that a reply changes goes out the same way: see [Replies to findings](replies.md).
- `post` submits the verdict as its own review event: Approve as `APPROVE`, Request Changes as `REQUEST_CHANGES`, Comment as `COMMENT` (on the first part of a split review; later parts are comments).
- GitHub refuses approve and request-changes on your own pull request, so when the author is the reviewer's identity (the `gh` login, or the App bot; the same identity that decides whose markers count) the review goes out as `COMMENT`.
- So it does when that identity cannot be determined, or when GitHub rejects the event with 422: it falls back to `COMMENT` once, and the `post` output says `event` and `downgraded` (`self-review`, `identity-unknown`, or `rejected`; the tracker's `posted` row and `explain` carry both), so a review is never lost.
- The 422 reason carries GitHub's own message: `GitHub rejected the review (HTTP 422): <message>`, one line, at most 300 characters.
- GitHub allows one pending review per identity per pull request, and a second `POST` then gets 422. Before it posts, `post` lists the reviews, and a `PENDING` one stops the run with exit 13 and the reason naming its id. It is never submitted or deleted: a person submits or deletes it, then the run is repeated. A failed read of the reviews also stops the post, and says nothing was posted.
- Thread replies go through REST, which never opens a pending review. Each reply first checks for a pending review of this identity and sends nothing while one is open.
- A reply whose POST fails with a 5xx or a dropped connection may still have landed: the thread is read again, and a reply found there counts as sent. One not found is reported and never sent a second time.
- The author comes from the run's `context.json` when it is for the same head, and from the host otherwise.
- The first-line tag, hidden marker, labels and check run are unchanged and still decide `status`; GitHub's own review state is not trusted.
- An `APPROVE` clears the reviewer's earlier request for changes by itself, but a later `COMMENT` does not on GitHub, so the pull request would stay blocked after the blocking findings were fixed.
- When the review goes out as a `COMMENT` and the verdict no longer requests changes, `post` dismisses the reviewer's own earlier reviews that are still in the changes-requested state, with a one-line message that links the new review. "Own" means written by the trusted identity and carrying the hidden marker; nobody else's review is ever touched.
- This is the only dismissal the tool performs.
- If the identity is unknown, the lookup fails, or GitHub refuses a dismissal, the post still succeeds and `warnings` names each review left standing.
- `dismissed` in the output lists the dismissed review ids; a dry run lists what it would dismiss as `wouldDismiss` and dismisses nothing.

## Retries

- GitHub calls survive transient failures.
- Every `gh` call goes through one retry policy (`src/gh-cli/retry.mts`): 3 tries per call, so 2 retries, waiting about 1s then 2s (each wait is jittered to between half and all of its step, and no backoff exceeds 8s).
- A `gh` call has a time limit (`src/gh-cli/call-timeout.mts`). One stopped there is transient, but gets one retry, not two.
- `git fetch`, `ls-remote` and `clone` have limits in the same file and one retry at the limit; their other failures, and local `git` commands, are left as they are.
- The benchmarks' fetches bring full history, so they get the `clone` limit.
- A 502, 503 or 504, a reset, timed-out or dropped connection, and a secondary rate limit or 429 are transient; a wait GitHub names with `retry-after` is honoured up to 60s, and a longer one fails the call.
- Every other failure (401, 403, 404, 422, other 5xx, a missing `gh`, bad App config) fails at once.
- Reads are retried, and so are the writes that are safe to repeat: adding or removing a label and setting a commit status, and dismissing one named review (a repeat that is answered with "already dismissed" counts as done).
- A review POST is never repeated blindly, because a request that timed out may have landed; and the check-run POST is not repeated either, since a repeat would make a second check run.
- A command that retried anything prints one stderr line, `warning: N GitHub calls were retried after transient failures`.
- A command also prints one stderr line per call stopped at its limit, with the call and how long it ran; [`run`](run.md#the-json-line) puts these in `problems` instead.

## Read-back

- The first part of a review also carries a hidden `<!-- final-review-description <sha256> -->` marker: a hash of the pull request title and description the review read.
- A request for a head whose newest trusted review has this marker with a different hash is reviewed again; a review without it counts as unchanged.
- A reply-only re-assessment keeps the hash of the review it answers.
- Editing the description alone requests nothing.
- Every review that `review` produces gets its own `reviewId` (a random UUID, made once and saved in `review.json`), and every posted part carries it as a hidden `<!-- final-review-id ... -->` marker beside the verdict and part markers.
- Before submitting anything, a real `post` looks for reviews by the reviewer's own identity (only those count, since anyone can copy a marker) that carry this id and this head for every part.
- If they are all there it submits nothing and succeeds: it prints `outcome: "noop"`, `reason: "review already posted"` and the existing `urls` and `reviewIds`, and still closes the request and in-progress labels.
- A review of the same head with a new id, such as `run --force` makes, posts normally.
- A review with only some parts posted is not a no-op; `post` posts all its parts again.
- A `review.json` without a `reviewId` (an older run directory, or one written by hand) is given one at post time, so it posts, and the output warns that a repeat of that file cannot be detected.
- If the identity or the reviews cannot be read, the check is skipped with a warning and the post goes ahead.
- `post` confirms what it posted.
- Before submitting, it records which reviews already exist; after, it reads the pull request's reviews back and looks for the reviews that are new, written by the reviewer's own identity (the same one that decides whose markers count), and carry this head's hidden marker: the verdict marker for the first part, the part marker for each later part.
- Exactly one per part is a confirmation, and the `post` output lists the ids as `reviewIds` (the tracker's `posted` row keeps the first as `reviewId` beside `reviewUrl`, taken from the confirmed review).
- A review POST that fails transiently is retried only after the read-back shows that part is not there (so a post that timed out but landed is not repeated once the read-back sees it), up to the same 3 tries and backoff; if it landed, `post` carries on with the review it found.
- If the reviewer's identity or the review list cannot be read, the post is not retried at all and says the review may have posted.
- GitHub's review list can lag behind a review it just accepted, so a read-back that misses a part is repeated twice more, 1s apart, before the part is called absent; the same re-reads precede deciding that a timed-out post did not land.
- A part still missing after that fails the command, and the check is not completed.
- More than one new review with the same marker is a warning in `warnings` naming every link; nothing is deleted or dismissed.
- Dismissing the reviewer's own earlier request for changes happens only after the new review is confirmed, so a failed or unconfirmed post never leaves the old block cleared with no new review (the output then warns that it was not dismissed).
- A read-back that fails after its own retries is also a warning (the review was submitted but could not be confirmed, `confirmed` is false), not a failure.
- A dry run reads and confirms nothing.

## Replies to other reviewers

- When `review.json` has `answers` and the `answers` setting is on ([configuration](configuration.md#answers)), `post` replies in each thread once the review is confirmed as posted (otherwise every answer is reported as skipped), with the same identity as the review.
- The reply is the body, then either the location or `Rule: [<plugin>:<skill>](<link>)`, followed by `: "<quote>"` only when a verified quote exists and by the location in backticks when given.
- A skill with no known link is named plainly.
- It re-reads the threads first and skips one that is gone, resolved, longer than what was read, already answered by this reviewer, or whose final text mentions someone.
- It never resolves a thread.
- A failed reply does not fail the post.
- The `post` output has `answers: { replied, skipped, failed }`, or `{ off: true }` when the setting is off.
- A dry run replies to nothing.

## Posted text length

- Posted text should be short, and says nothing twice.
- The review body does not list the findings: an inline comment carries its finding in full, and a finding with no commentable diff line (or one GitHub could not place) appears once, in full, under "Not on a diff line".
- The body has the verdict line, counts, class line, summary, and the sections below; only a standing finding (still open in an earlier review's thread) is named in a one-line bullet.
- A review body targets 1,200 characters (the hidden marker and collapsed details do not count) and an inline comment 800 (its collapsed `For the fix` section does not count).
- Above a target, `post` and the `review` preview list a warning (`warnings` in the `post` output, "Posted text" in `report.md`) and the text posts anyway; length never refuses a post or holds a run.
- `--body-target` and `--inline-target` change the targets.
- A fixed, conservative pattern list also warns when authored text narrates the review (the verifier, a pillar, tool names, first-person process, praise); it never refuses.
