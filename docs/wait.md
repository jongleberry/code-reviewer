# Waiting for work

```
code-reviewer wait --owner LOGIN[,LOGIN...] [--timeout 2h] [--cursor-name NAME]
                   [--ignore-sender LOGIN]... [--label NAME]...
```

```mermaid
flowchart TD
  Start[Start] --> Saved{Saved cursor?}
  Saved -->|Yes| Due[Check due parked requests]
  Saved -->|No| Poll
  Due -->|Eligible request| Work
  Due -->|None| Poll
  Poll[Poll all owners] --> Filter[Check events and due parked requests]
  Filter -->|Request or reply needs attention| Work[Return work]
  Filter -->|Lost history| Gap[Hear every owner, move the lost ones to now, return gap]
  Filter -->|Nothing actionable| Time{Timed out?}
  Time -->|No| Poll
  Time -->|Yes| Stop[Return timeout]
```

| Flag                       | Purpose                                        |
| -------------------------- | ---------------------------------------------- |
| `--owner LOGIN[,LOGIN...]` | One poll covers all listed owners              |
| `--timeout 2h`             | Wait limit, default `2h`                       |
| `--cursor-name NAME`       | Select a saved cursor                          |
| `--ignore-sender LOGIN`    | Ignore a sender (repeatable)                   |
| `--label NAME`             | Watch an additional request label (repeatable) |

- Authenticate with the login saved by `hook-harness login` or set `HOOK_HARNESS_URL` and `HOOK_HARNESS_TOKEN`.
- Install or update the CLI with `pnpm add -g @jongleberry/code-reviewer`. The CLI polls [hook-harness](https://www.npmjs.com/package/hook-harness) in process via `hook-harness/client`.
- Filter events in code. Most review comments are agent replies in CodeRabbit threads under the author's login. Drop them without waking the session.

It prints one JSON line and exits:

| Exit | `outcome` | Meaning                                                                                                                                                |
| ---- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | `work`    | `requests` to review, or `attention` from a replies run                                                                                                |
| 0    | `gap`     | hook-harness lost history: run `queue` to sweep, skipping `held` entries except one whose head moved (one unforced `run`, as in the review-loop skill) |
| 11   | `timeout` | `--timeout` passed with nothing to do (default `2h`)                                                                                                   |
| 12   | `error`   | a configuration problem (a bad flag or an unknown one, an unknown identity, the App, the hook-harness login or token, a rejected cursor)               |
| 13   | `error`   | hook-harness outage: five failed polls in a row for one owner                                                                                          |

- The line is `{outcome, exitCode, requests, attention, handled, dropped, problems, gap, timedOut, cursor, error}`.

## Parked requests

### Requests during a review

- Park the request until the next poll. Recheck it even after a restart.
- Leave the label in place so `run` can read the original requester’s checks.
- If the label disappears, report the queued request in `problems`. Restoring the label could undo a cancellation.

### Concurrent claims

- GitHub labels have no owner. A losing claimant leaves an active review check’s claim alone.
- Two machines can still claim before either opens its check.
- Before clearing an in-progress label with no active check on the current head, verify whether another machine is starting a review or following a push.

### Usage limits

- `run` stores [usage-limited requests](run.md#when-a-usage-limit-stops-the-review) in `parked-<owner>@<repo>-<pr>.json` in the state directory.
- Each record stores the request's `until` time (ISO). `run` prints the same time as `parkedUntil` in its JSON line (`dueParked` in `src/review/park-record.mts` reads `until`). It is not the `wait --timeout`, which only limits how long this command runs.
- These records are separate from events. Each `wait` checks only its own `--owner` values after every poll.
- With a saved cursor (`wait-<cursor-name>.cursor`), check before the first poll: return eligible work at once, otherwise poll.
- Without a saved cursor, poll first, so the cursor is saved before work is returned.
- Once `until` has passed, check that the PR is open, the request label remains and the head is unhandled. Then clear the record and return the request in `requests`.
- `--keep-parked` (used by [`dispatch`](dispatch.md)) leaves the record of each request it hands back on disk, so the caller drops it only once a run has finished the request. A record for a closed, handled or label-less request is still dropped. Without the flag `wait` removes the record when it hands the request back, as the agent loop expects: it runs the request right away and nothing else would drop the record.
- A request that was parked under `--post hold` is returned with `post: "hold"`, which the loop passes on to `run`; one parked before this field existed has none.
- A request that was reviewed or closed meanwhile is dropped.
- Nothing is returned before the time.

## Request labels

- `wait` watches each owner's `labels.requested` and any `--label`.
- It ignores the reviewer's own label events unless a lost claim, moving head or `abort --requeue` recorded a retry.
- The record admits one event within `REQUEUE_RECORD_MAX_AGE_MS` of the write.
- A lost claim can retry the same head.
- A record naming a head requires a different head.
- Saved hold mode and focus points remain available to `run` after the event is consumed or expires.
- `wait` drops requests for issues and unmerged closed pull requests.
- It also drops requests when the request label is no longer on it (events replay for a day, so the label is the truth), or when `run`'s own first check would decline the head: already reviewed, held, or stopped at the cost ceiling (`preflight`, see [Unattended runs](run.md)).
- Like `run`, that check clears the request label of a head that was already reviewed (one whose title or description changed since the review is not: it passes).
- What is left is `requests: [{repo, pr, headSha}]`, one per pull request at its current head.
- Start `run` for each.

## Replies in this reviewer's threads

A `pull_request_review_comment` `created` event is dropped, in this order, when:

1. the sender is this reviewer or in `--ignore-sender` (default `coderabbitai[bot]`);
2. the comment starts a thread (the payload has no `in_reply_to_id`), or the thread's first comment
   is not this reviewer's (one read per thread: `GET pulls/comments/<in_reply_to_id>`); a root
   that was deleted (HTTP 404) is dropped as `gone` when every root on the pull request is gone,
   and a live root of this reviewer's still counts. Any other failed read is listed in `problems` (`could not check the reply`) and counted as dropped (`reply check failed`), since no replies run started;
3. the pull request is closed;
4. this reviewer has no review of it;
5. it carries a request or held label (a review reads the replies itself, and a held one is for a person).

- A reply on a pull request that carries the in-progress label is not dropped: it waits and is tried again on every poll, up to 60 polls (about five minutes), then dropped as `in progress too long`.
- A wait that returns while one still waits lists it in `problems`; a crash loses it.
- Otherwise `wait` runs [`replies --post auto`](replies.md) in a child process using the current checkout's CLI.
- After a pull, the next reply uses the updated code without restarting `wait`.
- A held (10) or failed (12, 13) result, or any result that carries `attention` lines (a write that failed, a claim that was not released), goes to `attention` with its `reason`, `attention` lines and `applyCommand`; an applied or no-op result without them is only counted in `handled` and does not wake the session.

## Gaps

A gap means hook-harness no longer holds some events after an owner's saved position.

- `wait` polls until every owner has answered, so one `gap` covers all of them. Events of owners with no gap are handled as usual, and their `requests` and `attention` are on the `gap` line.
- A failing owner is not waited for.
- It then moves each owner with a gap to the current time. The queue sweep covers the requests before it, and the next `wait` reads the events after it.
- The sweep does not run replies: a reply to such an owner that hook-harness still held is skipped.
- hook-harness reports a gap for any position older than its history, so an owner with no events for that long reports one again.
- With `--keep-parked`, `wait-<cursor-name>.gap` in the state directory records that a sweep is owed. Each `wait` returns `gap` until [`dispatch`](dispatch.md) empties it, after it has read the queue and finished the runs. So a round that stops early is swept again.
- Without the flag, run `queue` as soon as `wait` returns `gap`: nothing records it.

## State and failures

- The cursor is kept in `wait-<cursor-name>.cursor` in the state directory (see [the tracker](tracker.md)), and moves only after a batch is handled, so a crash replays it.
- It is the cursor hook-harness prints, covering every owner, in the format `hook-harness wait` saves, so either can resume the other: the review loop's cursor from the CLI keeps working.
- A cursor hook-harness rejects is a configuration problem (exit 12) naming the file; delete it to start from now.
- `--timeout` is an abort signal on the poll; the wait ends with exit 11 and the last cursor.

- hook-harness retries a failed poll itself, with a growing pause (10s, 20s, 40s, 80s).
- `wait` counts the failed polls in a row for each owner (a good poll for that owner resets its count) and returns the outage with exit 13 at five, about two and a half minutes: long enough to ride out a rate limit or a relay restart, short enough that the loop hears of a real outage within minutes.
- A poll that cannot succeed is a configuration problem instead (exit 12), without a retry: no login, a token the relay refuses (401) or whose scope lacks an owner (403), a request the relay rejects (400), or a relay URL that is not `https` (or `http` on localhost).
- A failed read of one pull request is listed in `problems`: its request is still returned (`run` checks it again), a failed read in the reply checks is a `problems` entry and a counted drop, and a failed replies run goes to `attention`.

## Daily outcomes sweep

- Once per UTC day for each `--owner`, `wait` runs [`outcomes --owner`](outcomes.md) and then `outcomes digest` (no model; clones from `CODE_REVIEWER_CLONE_ROOT`, else the compare API answers).
- It needs no setting: it reads GitHub, writes files in the state directory, settles a finished pull request's branch notes when a [learnings](configuration.md#learnings) service is configured, and may fetch commits by SHA into a local clone (no refs, tags or `FETCH_HEAD` change).
- It runs to its end before the poll starts, before any event is read or the cursor is written, so a few minutes' delay at the start of the first wait of a day loses nothing: hook-harness replays events from the cursor, and with no saved cursor the poll starts from the time the wait began (`since`), not from when the sweep ended.
- Due owners are swept oldest attempt first, never-attempted ones before all, so an owner that uses the whole deadline goes last next time.
- A running marker that cannot be taken skips the sweep, and one that cannot be cleared is reported, both in `problems`; neither stops the poll.
- `outcomes` runs as a child process, and a deadline of 10 minutes for the whole sweep (`SWEEP_TIMEOUT_MS`) kills it, so `wait` is not kept alive after it prints.
- A `gh` or `git` call the child had in flight may still finish by itself.
- A sweep that skipped pull requests it could not read (`unread` in the `outcomes` summary) is a failure for that owner: its day is not recorded and it is retried in an hour.
- `wait` repeats batches of up to 50 PRs while the count still due this UTC day (`behind`) falls and time remains. All owners and batches share the same 10 minutes.
- If progress stalls or the deadline interrupts a later batch, the attempt is partial. The record keeps the last completed batch's `behind` count and the previous `day` and `failedSince`. The next eligible wait resumes after an hour.
- The child's `warnings`, such as a failed fetch or a compare cut off at GitHub's file limit, are added to `problems` (the first three per owner, then a count), whether or not the owner's sweep succeeded; pull requests it could not read fail the owner and are named in that failure, not again among the warnings.
- The digest is written whenever a sweep ran, even if an owner failed, since it may have stored results before it did.
- Two kinds of record sit in the state directory.
- `outcomes-sweep-<owner>.json` is `{day, attemptAt, failedSince, behind?}`: the UTC day of the owner's last success, the time of its last attempt, and the UTC day of the first failed attempt since the last success (set when absent at each attempt, left out after a success).
- A sweep is due for an owner when `day` is before today and no attempt was made in the last hour (`SWEEP_RETRY_MS`); the attempt is recorded before the sweep starts, so a failed or stopped sweep is tried again an hour later, not on every poll.
- `outcomes-sweep.running` exists only while a sweep or a manual `outcomes` run writes the store: it holds when it began, the holder's process id and a token.
- It is taken by an exclusive create, which fails if the file exists, so of two waits started in the same instant exactly one sweeps and the other skips without a problem.
- A marker is abandoned when it is older than twice the deadline and its process is gone (a manual run has no deadline, so a live one keeps its marker for up to a day).
- It is taken over under an exclusive claim file named for that marker (`outcomes-sweep.running.takeover.*`), which contenders never delete, so two waits that both see it abandoned cannot both hold it.
- The holder removes the marker only when it still carries the holder's own token.
- The sweep's `outcomes` child gets the token in `CODE_REVIEWER_SWEEP_TOKEN` and does not take the marker again.
- Waits for different owners and manual runs therefore never rewrite `outcomes.jsonl` from separate snapshots.
- The day is recorded only after the sweep and the digest both succeeded.
- A failure is one line in `problems` (`outcomes sweep for <owner> failed: ...`, `stopped after Ns`, or `outcomes digest or sweep record failed: ...`) and never changes `outcome`, the exit code or the requests.
- [`doctor`](doctor.md) warns when an owner's last sweep is older than a day.
- Only one `wait` should run per cursor name and set of owners.
- A `--ignore-sender` replaces the default list; this reviewer's own login is always ignored for comments, and for request label events too except the one a requeue record lets through (see above).
