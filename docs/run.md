# Unattended runs: `run`

- [`dispatch`](dispatch.md) starts `run` for each request, at most 3 at once, and retries a failed run once.

- [Exit codes](#exit-codes) · [Rebase needed](#rebase-needed) · [The check run](#the-check-run) · [A head that moves during the run](#a-head-that-moves-during-the-run)
- [The JSON line](#the-json-line) · [Hold rules](#hold-rules) · [When the cost ceiling stops a review](#when-the-cost-ceiling-stops-a-review) · [When a pull request is too large for GitHub's diff](#when-a-pull-request-is-too-large-for-githubs-diff)
- [When a usage limit stops the review](#when-a-usage-limit-stops-the-review) · [When the post is not certain](#when-the-post-is-not-certain) · [Config](#config) · [Using it from another agent session](#using-it-from-another-agent-session)

```bash
code-reviewer run --repo owner/name --pr N [--post auto|hold] [--effort low|medium|high] [--model STEP=HARNESS:MODEL]... [--max-cost USD] [--quiet] [--force] [--jobs N] [--clones DIR] [--focus FILE]
```

| Flag                          | Purpose                                                                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--repo owner/name`, `--pr N` | Select the pull request                                                                                                                                                         |
| `--jobs N`                    | Limit concurrent pillars                                                                                                                                                        |
| `--clones DIR`                | Set the clone root                                                                                                                                                              |
| `--effort`                    | Choose low, medium or high effort                                                                                                                                               |
| `--model STEP=HARNESS:MODEL`  | Override a step (repeatable)                                                                                                                                                    |
| `--focus FILE`                | Supply requester points                                                                                                                                                         |
| `--quiet`                     | Suppress progress                                                                                                                                                               |
| `--max-cost USD`              | Override [the cost ceiling](configuration.md#limits)                                                                                                                            |
| `--force`                     | Skip the first check (already reviewed, held, stopped at the cost ceiling), the [usage-limit gate](#when-a-usage-limit-stops-the-review) and the [rebase check](#rebase-needed) |
| `--post`                      | Choose automatic posting or hold for a person                                                                                                                                   |

- Dispatch one label request unattended.
- One process posts or holds the review.

```mermaid
flowchart LR
  Requested[requested] -->|Claim| Processing[processing]
  Processing -->|Post| Clear[Labels cleared]
  Processing -->|Hold| Held[held]
  Held -->|Manual post| Clear
  Processing -->|Requeue| Requested
```

- See [label settings](configuration.md#labels-and-checkrun) and [request commands](final-review.md).

1. Checks the preconditions: every configured rule plugin (by default `no-mistakes-rules`, `ratchet-workflows`, `ratchet-github`, `ratchet-backend` and `ratchet-code`; see [`rulePlugins`](configuration.md#ruleplugins)) is enabled at user scope,
   the machine config and the repository's own file have no problems (the same check `review` makes), and auth resolves.
2. Reads the pull request and declines it (a no-op) when the newest trusted review already covers
   the head, another session holds it, or an unposted review of this head waits in a run
   directory. `--force` skips these checks. A head whose newest review recorded a title and
   description hash that no longer matches (see [posting](posting.md#read-back)) is not covered:
   the request is reviewed, as a light follow-up with an empty diff since the reviewed head, in its own run directory so the earlier review's evidence stays. It is light only while the base is the one the earlier review used (a retarget, or an unknown base, gets the normal plan). `--force` plans as it always did.
3. Checks the head out in a temporary git worktree under the OS temp directory, from the local
   clone in `--clones` or `CODE_REVIEWER_CLONE_ROOT` after fetching the head. Without a local
   clone it makes a full clone there instead. The tree is removed on success, on failure and
   on `SIGINT` or `SIGTERM`.
   With [`requestFocus`](configuration.md#requestfocus) enabled and no `--focus`, it first reads the
   requester's check list from the request (see
   [Points read from the request](review.md#points-read-from-the-request)).
4. Runs `review` in-process. `review` makes the claim, so a lost claim is a no-op with a reason;
   `run` adds the request label first when neither it nor the in-progress label is present.
5. Posts through `post` (which records the tracker row and moves the labels), or holds.

- Progress goes to stderr: the lines `review` writes for each step (see [Progress and the cost ceiling](review.md#progress-and-the-cost-ceiling)), which `--quiet` turns off.
- Stdout is exactly one JSON line.
- `--max-cost USD` sets the review's cost ceiling (a circuit breaker for runaway runs) over [`limits.maxCostUsd`](configuration.md#limits), which is 25 US dollars by default (a normal review costs a few dollars; raise it for very large pull requests); a bad value fails the precondition check.
- A merged pull request is reviewed only when it still carries the request label and its merged head has no review by this reviewer (the same check that makes a reviewed head a no-op).
- Such a review cannot block the merge, so `run` reports it with `postMerge: true` and the loop hands any findings to the supervisor session ([review-loop](../skills/review-loop/SKILL.md)).
- The claim and the labels work as on an open pull request: the request label is removed and the check run is completed.

## Exit codes

- Defined once, in [`src/run/output.mts`](../src/run/output.mts).
- They avoid 1 and 2, which other commands use.

| Code | `outcome` | Meaning                                                                                            |
| ---- | --------- | -------------------------------------------------------------------------------------------------- |
| 0    | `posted`  | The review was posted, or a skip plan was closed out.                                              |
| 10   | `held`    | The review is finished and waits for a human. Nothing was posted.                                  |
| 11   | `noop`    | Nothing to do; `reason` says why (already reviewed, in progress, held, claim lost, rebase needed). |
| 12   | `error`   | A precondition or a flag failed before any label changed.                                          |
| 13   | `error`   | The run failed after starting; the claim was released.                                             |

## Rebase needed

- A pull request that cannot merge as it is is not reviewed, because a verdict on code that has to be rebased first (and an Approve on a conflicting head) is noise.
- After the claim, `claim` reads the pull request once more and declines it when GitHub reports a merge conflict (`mergeable` false, state `dirty`) or when its base is not the default branch and it is not in a native GitHub stack (`stacks?pull_request=`) based on the default branch.
- A pull request on another base outside any native stack is asked to open one (`gh stack`) or retarget; one in a native stack based elsewhere is asked to retarget the stack.
- A `mergeable` that GitHub has not computed yet, a stacks API that cannot be read (a 404 where native stacks are unavailable) or a failed read does not block.
- The claim is given back with no request and no hold, one issue comment tells the author what to rebase (carrying a hidden `final-review-rebase` marker for the head and reason, so a second request on the same head posts nothing new), and the check run completes as `action_required` titled `Rebase needed` (`Native stack needed` outside a native stack), so it never reads as a pass.
- It posts no review, so `status` does not count the head as reviewed and the next request re-checks: a pushed head or a retarget to the default branch is reviewed normally.
- `--force` and a follow-up on a moved head skip the check.
- `run` exits 11 `noop` with `reason` starting `rebase needed`.

## The check run

- `run` always shows the review as a check on the head it claimed ([`checkRun`](configuration.md#labels-and-checkrun) names it): in progress from the claim, then completed on that same check run.
- A posted review completes it as success, failure or neutral (Approve, Request Changes, Comment) and links the first review URL.
- A held review (a hold rule, `--post hold` or the cost ceiling) completes it as `action_required`, titled `Held for a person: <reasons>`, linking the pull request; `post` completes the same run later.
- A run that fails after the claim completes it as `cancelled` with the reason.
- When the head moved, the old head's check run is completed as `cancelled` and the new head gets its own (see below).
- A `noop` writes nothing.
- Under the `gh` login the same states are commit statuses (a held review is `pending`).
- A check that cannot be opened at the claim fails the claim; one that cannot be completed never loses the review, but `run` lists it in `attention` and `post` exits non-zero until it is written.

## A head that moves during the run

- When the head moves (found by `prepare`, a skip review or the preview inside `review`, or by `post`), `run` keeps its claim, reads the new head and reviews it as a follow-up on the same machine, then posts that review, at most `MAX_FOLLOW_UPS` times in one run.
- Before each follow-up it checks that the in-progress label is still on and no hold or completion appeared; if the claim is gone it stops without posting or releasing the hold, completion or request that replaced it (only its own in-progress label is removed).
- The new head goes through the same gates as an ordinary run, ignoring only this run's own in-progress label: a review of that head, an unposted review waiting, or an earlier cost stop ends the run as a `noop`: the claim is dropped, or, for a reviewed head, the request label is cleared as an ordinary run does.
- A follow-up that cannot be set up (the new head cannot be read or fetched), or a head that is still moving after the last follow-up, releases the claim with the request put back and says so in `attention`.
- Before restoring a request, a lost claim, a moving-head retry or `abort --requeue` writes `requeue-<owner>-<repo>-<pr>.json` in the state directory.
- This lets `wait` accept one of the reviewer's own request events within `REQUEUE_RECORD_MAX_AGE_MS` of the write.
- A retry that gave up on a moving head needs a different head.
- A lost claim can retry on the same head.
- `REQUEUE_RECORD_MAX_AGE_MS` applies only to the event.
- Saved `--post hold` and focus points survive event delivery, checkout failure and another `abort --requeue`.
- On the same machine, `run` checks who last added the label.
- It discards the options for a different requester and stops if it cannot verify the actor.
- After posting or holding the review it clears the saved options.
- A move found before the claim leaves no claim to keep: the pass starts again from the ordinary checks.
- A follow-up takes no new claim: it keeps the in-progress label it holds, removes only the author's new request, and never removes a hold or a completion, even under `--force`.

## The JSON line

| JSON fields                                  | Meaning                                                                                             |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `repo`, `pr`, `headSha`, `postMerge`         | PR and revision. `postMerge` is `true` if already merged at review time, otherwise `false`.         |
| `outcome`, `exitCode`, `reason`, `problems`  | Command result                                                                                      |
| `verdict`, `event`, `reviewUrl`, `reviewIds` | Decision, actual posted event, URL and IDs read back by `post` (one per part)                       |
| `held`, `released`                           | Reasons posting stopped and rules skipped after [human release](#released-holds)                    |
| `findings`, `questions`, `flags`             | Counts by severity, questions and flag kinds for both `hold` and `notify`                           |
| `friction`                                   | Preparation and model [reports about the reviewer](review.md#friction) as `{step, kind, what}` rows |
| `costUsd`, `tokens`, `mode`, `tree`          | Usage, review mode and checkout type (`worktree` or `clone`)                                        |
| `runDir`, `explainPath`, `postCommand`       | Artifacts and manual posting command                                                                |
| `attention`                                  | Matching reasons, problems and one line per `notify` flag even after posting                        |
| `usageLimit`, `parkedUntil`                  | [Usage limit and retry time](#when-a-usage-limit-stops-the-review)                                  |

- Fields that do not apply are `null`, or `[]` for lists.
- `attention` is a list of short reasons a person should look; it includes a notice when the reviewer posts with the local `gh` login.
- A posted review's `attention` also carries the warnings `post` printed: a duplicate review, an earlier request for changes left undismissed, or a review it could not confirm.
- A `git` or `gh` call stopped at its [time limit](posting.md#retries) is in `problems`, with how long it ran and whether it was tried again, even when the retry worked. It is in `attention` too only when it ended the run.
- Warnings about the wording itself (text over its length target, narration) are not in `attention`; they are in `post`'s own output.
- `explainPath` is a Markdown file `run` always writes with the output of `explain`, for posted and held runs alike.
- Inspect it privately before sharing it.
- For a possible secret, keep all run files private.
- `run` talks to no document service.

## Hold rules

- Finished reviews post by default. The loop shows matching reasons in `attention`.
- Add a rule to `run.hold` to wait for a person when it matches. The list defaults to `[]`.
- `--post hold` holds every run (`held` lists `post-hold`).
- One rule is built in and not configurable: `incomplete` always holds (see the table).
- No rule matches file names or holds for size. The verifier chooses the action for each [flag](review.md#flags).
- Without a configured GitHub App, the reviewer posts with the local `gh` login and reports it in `attention`. A broken App configuration stops the run before it claims the pull request. The reviewer never falls back to the login.

| Rule              | Matches when                                                                                                                                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `unclear-intent`  | The review has open questions, including the question that asks an author to state an unstated trade-off (see [Flags](review.md#flags)). The review waits only if `run.hold` includes `unclear-intent`.                                    |
| `flagged`         | The review raised a flag with action `hold` (or none): a concern only a person can settle (see [Flags](review.md#flags)). A `notify` flag does not hold. Posted text does not change.                                                      |
| `cut-short`       | The diff was cut short, or the conversation was (see [what the conversation read covers](review.md#what-the-conversation-read-covers)), so the review did not see the whole change. Size alone holds nothing.                              |
| `partial-failure` | The evidence run or the verifier failed or was blocked.                                                                                                                                                                                    |
| `incomplete`      | Built in, always on, never carried. A pillar's input or output was cut, it timed out or it never answered (see [Incomplete reviews](review.md#incomplete-reviews)). The review-loop orchestrator covers the gap, journals why, then posts. |

- A held run releases the claim and sets the `held` label (default `final-review:held`) instead of the request label, so the pull request stays visible in `queue` but another machine's loop, which would read a request label as a fresh request, does not claim it.
- A person who adds the request label again does not undo the hold: `claim` declines it, and only `run --force`, `claim --force`, `post`, `skip` or `abort` clears it.
- It leaves the review in `runDir` and the tracker row at `reviewed`, which makes a later `run` of the same head a no-op rather than a loop.
- `queue` reports such a pull request as `held`, with its `runDir`, instead of `requested`, so a loop can tell it from a fresh request.
- When the hold includes `incomplete`, the `queue` entry also has `incomplete`, one line per pillar gap, and `held`, every rule that held the review.
  `held` adds `unknown-rules` when `held.json` was not written for the draft in `review.json`.
  The entry has `covered: true` when `runDir/covered.md` records that the gap is covered.
- Two facts make an entry `held`: the `held` label (set by any machine, so it covers a hold made by another machine, and has no `runDir` there) and this machine's own tracker, which finds an unposted review of the same head with `review.json` still there (it also covers a hold made before the label existed).
- The label holds only the head it was placed on: a head pushed after the hold is reviewed by an unforced `run` or `claim`, which clears the stale label (the timeline decides; if it cannot be read, the hold stands).
- With `--post auto`, a held review is posted by a human, after reading the document at `explainPath`, with the printed `postCommand` (`code-reviewer post ... --input RUNDIR/review.json`), which clears the held and request labels along with the in-progress one.
- Running that command again for a review already posted is a no-op ([posting](posting.md#read-back)).
- `run --force` reviews the head again.

### Possible secrets

- A possible secret adds `possible-secret` to `held` even if another rule or `--post hold` already stopped the review.
- Keep the run directory private.
- Do not paste its contents in chat or attach them to a document.
- Open `explainPath` locally.
- The explainer lists each matching review body, inline comment or enabled answer with matches masked as `[REDACTED]`, but the original draft and other run files may still contain the value.
- Inspect `runDir/review.json` privately, including findings and thread answers.
- Remove the suspected secret from the draft and check the edited text before running `postCommand`.
- Editing the explainer has no effect.
- The command scans again and refuses unchanged matching text.
- For a held reply, open the local `held-replies-*.json` file named in the hold message.
- It keeps thread IDs, judgments and the masked text of each matching reply or reassessed review in `matches`.
- This file is for inspection only.
- If the review repeats an earlier title, finding or question, have the original reviewer correct that text on GitHub or request a fresh review to supersede it.
- Retrying `replies` regenerates judgments and can repeat the same earlier text.

### Released holds

- A person who posts a held review releases the rules it was held for.
- Later runs of the same pull request on the same machine skip a released `cut-short` hold and still report the cut-short read in `attention`.
- `unclear-intent`, `flagged` and `partial-failure` are never carried over, because they describe one run's content: a new match holds again if the rule is in `run.hold`.
- `--post hold` is not a rule and is never released.
- **Where it is stored.** A held run writes `held.json` (the rules) into its run directory. When a
  person runs `code-reviewer post` on that run, the command appends one line (repo, pull request,
  head, carried rules, time) to
  `released.jsonl` in the state directory. The automatic post of `run` never writes it, and a later
  run's `held.json` does not erase it. A later run reads only `released.jsonl`, so a pull request's
  text, labels and other machines' records cannot create a release. The newest release of each rule
  wins. A held run from before this file existed releases nothing.
- **Only the held review releases.** `held.json` also keeps the `reviewId` of the review the hold
  was decided on. `post` takes the `reviewId` from the hidden marker of the review it read back from
  the pull request and records a release only when it equals the one in `held.json`. When a failed
  submission is recovered by finding another draft of the same head and part, that draft's marker
  decides, so the held review's rules are not released for a review that never landed. A split
  review releases only when every part read back carries the held id. A post that could not be read
  back releases nothing; running `post` again finds the review already posted and records the release
  then. A replacement review that a `--force` re-run wrote beside an old `held.json`, another
  draft of the head, or a `held.json` from before this check releases nothing. A `jq` edit keeps the
  `reviewId`, so an edited copy of the held review still releases.
- **The ledger is private.** `released.jsonl` is written with mode 0600, and an existing file is
  restricted before the next line is appended.
- The run line's `released` lists what was skipped, for example
  `cut-short released at 1a2b3c4d5e6f`.

## When the cost ceiling stops a review

- A review that reaches [the cost ceiling](configuration.md#limits) has nothing to post, so `run` holds the pull request instead of failing it: exit 10, `outcome` `held`, `held: ["cost-ceiling"]`, `reason` and `attention` carrying the `cost ceiling reached ($X of $Y)` message, `costUsd` the spend so far, and no `postCommand` or `explainPath`.
- The claim is released and the held label set, so the pull request stays in `queue` and no other machine claims it.
- The tracker row is `failed` with the same reason and the cost, and a later `run` of that head is a no-op (11) that says so, so nothing retries it at the same cost.
- A human raises the ceiling or looks at the pull request, then reviews again with `--force`.
- It is not a harness failure and adds nothing to `harness-failures.jsonl`.

## When a pull request is too large for GitHub's diff

- A pull request above 300 files is reviewed from the checkout's own diff, which has no such limit.
- A failed local diff is retried once.
- When it fails twice and GitHub's refuses the diff for size, the review has no diff to read: `run` holds the pull request with exit 10, `held: ["diff-too-large"]` and a `reason` naming both failures, instead of failing it for a retry.
- When the local diff fails twice but GitHub's works, the review goes on and the local failure is in the review's `problems`; so is a failed local file list, and a failed local diff of a stack member or of the push since the last review.
- Those last two degrade as before (the member's diff is skipped, the plan reviews in full), with both reasons named; they do not hold the pull request.

## When a usage limit stops the review

- When a harness reports that its weekly or session allowance is spent (for Claude, a result whose `api_error` is `usage_limit_reached`), a step does not wait or retry: it moves to the next candidate at once, and fails when none is left.
- `run` exits 13 with a one-line `reason` such as `Skill selection failed, so no review was run: claude usage limit reached; resets Dec 4, 11pm (America/Los_Angeles)`, and the same line is the tracker row's reason.
- The line's `usageLimit` is `{harness, resetText, resetsAt}`: the reset as the CLI printed it, and as an ISO time when it could be read (`null` otherwise); it is `null` for any other outcome.
- A retry before `resetsAt` fails the same way.
- The step's failure is recorded in `harness-failures.jsonl` as `usage_limit`, and is never proposed as an issue.
- `run` then parks the request instead of leaving it to be retried at once.
- It puts the request label back (the claim took it off, so `queue` still lists the request), posts nothing, and writes two files in the state directory: `usage-limit.json` (this machine is limited until T) and `parked-<owner>@<repo>-<pr>.json` (this request waits until T).
- T is `resetsAt` plus five minutes (`PARK_MARGIN_MS`). It is stored as `until` in `parked-<owner>@<repo>-<pr>.json` and printed as `parkedUntil` in the line; both name the same deadline, and neither is the `wait --timeout`.
- When the reset is unknown (`resetsAt` null, or already past, or more than eight days away, which no weekly limit is) T is 60 minutes away (`PARK_FALLBACK_MS`), and `problems` says so, so the loop goes on trying at the normal cadence.
- While `usage-limit.json` is in force a `run` that passes its first check parks its pull request for the same T at once, with no claim, checkout or model call: exit 11 `noop`, `parkedUntil` and `usageLimit` set, the request label put on when a hand-run request had none (`wait` returns only a labeled request).
- `--force` skips this gate.
- Once T has passed the file no longer counts, and `wait` hands each parked request back (see [wait](wait.md#parked-requests)).
- A parked request keeps its post mode: a `--post hold` run records `"post": "hold"` in its parked file (nothing is stored for `auto`), both when a failed review parks it and when the gate does, and parking it again keeps a recorded hold.
- A hold, including the cost ceiling, is unaffected.

## When the post is not certain

- If `post` submitted the review but could not read it back, `run` still reports `posted` (the labels moved and the tracker row was written) and lists the problem in `problems` and `attention`: look at the pull request.
- If `post` throws because the review may or may not have landed, `run` exits 13 with a `reason` that says so, releases the claim without requeueing, and leaves `postCommand` null.
- The review stays unposted in `runDir` with a `reviewed` tracker row, so a later `run` of the same head is a no-op (11) and cannot start a second review of it.
- A person checks the pull request, then posts with `post` or reviews again with `--force`.
- GitHub retry warnings stay on stderr, after the JSON line; stdout is still exactly one line.

## Config

- A machine-only key, in the files described under [Configuration](configuration.md).
- A repository's own `.code-reviewer` file cannot set it, because it comes from the reviewed repository.
- Unknown rule names and keys are a config problem, which fails the precondition check.

```json
{
  "run": {
    "hold": ["cut-short", "partial-failure"]
  }
}
```

- This example holds incomplete reviews. Open questions and verifier flags still reach a person through `attention`.
- For one release, `run.rules` and `not-app-identity` are ignored and listed in `problems`.
- Delete the old settings and list any rules that should block posting in `run.hold`.

## Using it from another agent session

- Install the `code-reviewer` plugin for its skills and put the CLI on the session’s `PATH` with `pnpm add -g @jongleberry/code-reviewer`.
- A session on the standing loop dispatches `run` as a background command per label event, at most three at once, and reads only the JSON line and the exit code.
- After swapping labels, `claim` checks for `in-progress` without a request or hold.
- A mismatch gets a second read because GitHub can still show an earlier state.
- If the mismatch persists or a review landed during the claim, the run reports `claim lost` (exit 11).
- It removes `in-progress` if the swap added it.
- Only a swap that added `in-progress` restores a removed request that still appears on the second read.
- It records the retry before restoring the label.
- A follow-up that encounters a hold releases its own claim and leaves the hold and any request in place.
- GitHub labels have no owner ID or compare-and-set.
- Concurrent claims can both succeed or one can remove a label the other is using.
- See [`skills/review-loop/SKILL.md`](../skills/review-loop/SKILL.md).
