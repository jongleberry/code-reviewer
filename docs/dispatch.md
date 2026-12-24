# One round of the loop: `dispatch`

```bash
code-reviewer dispatch --owner LOGIN[,LOGIN...] [--sweep | --queue] [--timeout 2h] [--cursor-name NAME]
                       [--ignore-sender LOGIN]... [--label NAME]...
```

- The review loop's dispatch rules in one deterministic command, for the agent loop and a daemon to share.
- The [review-loop skill](../skills/review-loop/SKILL.md) runs `dispatch` instead of `wait` and `run` itself. A daemon shares the same command. Never run `dispatch` beside a hand-started `wait`/`run` loop ([Machine lock](#machine-lock)).
- Both modes are supported (owner decision, 2026-12-19, [#639](https://github.com/jongleberry/code-reviewer/issues/639)).
- Flags other than `--sweep` and `--queue` are [`wait`](wait.md)'s and are passed to it.

```mermaid
flowchart TD
  Lock[Take the machine lock] -->|Held by a live process| Refuse[Refuse, exit 12]
  Lock --> Mode{--sweep or --queue?}
  Mode -->|Yes| Queue[Read the queue]
  Mode -->|No| Wait[wait]
  Wait -->|Requests| Runs
  Wait -->|Gap or outage| Queue
  Wait -->|Exit 12| Stop[Configuration problem, exit 12]
  Queue --> Runs[run each request]
  Runs -->|Slot free while a run is going, first 30 minutes| More[Read the queue for new requests]
  More --> Runs
  Runs -->|Exit 13| Retry[Retry once]
  Retry --> Outbox
  Runs --> Outbox[One outbox file per run]
  Outbox --> Status[Print the status line]
```

## Rules

| Rule             | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Concurrency      | At most `--jobs` runs at once, each on a different pull request. Without the flag: [`limits.reviewJobs`](configuration.md#limits), 3 by default.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| New requests     | While a run is going and a slot is free, the queue is read again (when a run ends, and every 2 minutes) and its `requested` pull requests start, up to `--jobs`. Never an `in-progress` one, a parked one not yet due, or one the round already has: a failed, held or declined run waits for the next round, whatever its labels say. Like any sweep, the read does not apply `--label` or `--ignore-sender`, which are `wait`'s.                                                                                                                                                                                                                                                                                                    |
| Round end        | New requests are taken for 30 minutes from the round's first run, so a held or failed review is reported within that plus the runs still going. What was added but has not started by then is left to the next round, its label on. A round also ends as soon as no run is going.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Stacks           | The requested members of one stack run one at a time, bottom-up. Members nobody requested never run. Stack order comes from `queue`, read before runs that could share the round with another, and again with each new-request read. When it cannot be read (the queue or its open-pull-request read failed, `stackUnknown`, or a request is missing from the queue read), the repository's requests run one at a time until it is known, and `problems` says so.                                                                                                                                                                                                                                                                     |
| Hold mode        | A request parked under `--post hold` runs with `--post hold`, from `wait` or, in a sweep, from the parked record. Dispatch calls `wait --keep-parked`, so `wait` leaves the parked record on disk when it hands the request back; a dispatcher killed at any point after `wait` loses nothing. Dispatch drops the record only once a run has posted, held or declined the request. When a run exits 12 or 13 without parking the request, dispatch moves its record an hour on (hold mode kept), so `wait` does not return it first on every round and still reads new events; a sweep or the record's time brings it back. A request parked again by a usage limit keeps the time `run` wrote, and one that never started stays due. |
| Retry            | A run that exits 13 runs once more, unless a usage limit parked it (`usageLimit`) or it may have posted (`reason` says so). A retry that fails or exits 11 is a failure for a person.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Configuration    | A run that exits 12 stops new runs and new-request reads in the round. Requests that never started are listed in `skipped` and as `skipped` attention; their labels are still on, so `dispatch --queue` takes them after the fix.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Gap or outage    | After a `gap`, or a `wait` that failed unexpectedly (exit 13), the queue is swept. It takes `requested` entries and `held` ones this machine has no review for (`run` declines a current hold, exit 11), never `in-progress` ones. Each `held` one whose review is `incomplete` is listed in `attention` as `held`, in this and every other sweep, so the orchestrator takes it over. Its outbox line's `held` names every rule; with another rule besides `incomplete` the review also waits for a person, and once its gap is covered sweeps leave it alone.                                                                                                                                                                        |
| `--sweep`        | Session start only: sweeps instead of waiting, and also takes `in-progress` entries an earlier session abandoned, with `run --force`. An entry whose pull request changed in the last 30 minutes is left alone (a `run` can outlive a dead dispatcher) and named in `problems`; sweep again once it is idle. Never repeat it: it would force a live review.                                                                                                                                                                                                                                                                                                                                                                           |
| `--queue`        | Sweeps instead of waiting and leaves `in-progress` entries alone. For a loop that cannot use `wait`, and for taking `skipped` requests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Failing `wait`   | The error goes to `problems` (`wait failed: ...`) and the failed rounds are counted in `dispatch-wait-failures` in the state directory. The next round pauses 30 seconds, doubling to 10 minutes, before `wait`. From the third round in a row the failure is `wait-failing` attention. A good round resets the count.                                                                                                                                                                                                                                                                                                                                                                                                                |
| Post-merge       | A merged pull request is reviewed as any other. Findings or questions in the posted review are listed for the session to send to the supervisor; an approve is routine.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Message requests | Not handled: a requester's message and its `--focus` file stay in agent mode. A daemon takes label requests only; `requestFocus` supplies their focus points.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## Status line

- It is one short JSON line on stdout; the content is in the outbox.
- Fields: `{outcome, exitCode, source, ran, posted, attention, problems, friction, skipped, gap, timedOut, outage}`.
- `friction` lists `{repo, pr, outbox}` for runs that reported friction about the reviewer, routine posts included.

| Exit | `outcome`   | Meaning                                                                                  |
| ---- | ----------- | ---------------------------------------------------------------------------------------- |
| 0    | `done`      | The round finished and nothing needs a person (a round of replies handled counts too)    |
| 10   | `attention` | `attention` lists work for a person                                                      |
| 11   | `idle`      | `wait` timed out and nothing ran                                                         |
| 12   | `error`     | A configuration problem, including another dispatcher holding the lock, named in `error` |
| 13   | `error`     | An unexpected failure; `error` says what                                                 |

## What needs a person

- `attention` is `[{kind, repo, pr, reason, outbox}]`. A routine post adds nothing.

| `kind`                | When                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `held`                | A run exited 10: a rule matched, `--post hold`, or a safeguard                                                                                                                                          |
| `failed`              | A run exited 13 again after its retry, may have posted, a retry exit 11, or the queue is unreadable; `reason` ends with the run's `problems` (a request label or claim it could not restore or release) |
| `usage-limit`         | A harness's usage limit parked the request until `parkedUntil`; say it once; `reason` ends with the run's `problems`                                                                                    |
| `configuration`       | A run or `wait` exited 12, or the machine lock is held                                                                                                                                                  |
| `flagged`             | A run (posted, or a first-attempt noop) carries `attention` lines: a `notify` flag, a cut-short read, a local `gh` login                                                                                |
| `problems`            | A posted review reports `problems` (for example a harness timeout) and nothing else                                                                                                                     |
| `post-merge-findings` | A post-merge review has findings or questions; its flags and problems are listed too                                                                                                                    |
| `reply-held`          | A `replies` run that `wait` made is held                                                                                                                                                                |
| `reply-failed`        | A `replies` run that `wait` made failed (`reason` carries its attention lines too)                                                                                                                      |
| `skipped`             | A configuration problem kept the request from starting; its label is still on                                                                                                                           |
| `wait-failing`        | `wait` failed three rounds in a row                                                                                                                                                                     |

## Outbox

- `outbox/` in the [state directory](tracker.md): one file per finished run, written when that run ends (not at the end of the round), `<UTC time>-run-<owner>_<repo>-<pr>.json`, holding `{attempts, line, lines}` where `line` is the last attempt's `run` [JSON line](run.md#the-json-line) and `lines` holds every attempt's, in order (two after a retry). What a retried run's first attempt left behind (`problems`) is listed as `problems` attention, and its friction counts.
- A reply attention from `wait` is one file, `<time>-<kind>-<repo>-<pr>.json`, with the `wait` entry.
- `attention[].outbox` is the path. Nothing prunes the directory.

## Machine lock

- `dispatch.lock` in the state directory holds `{pid, startedAt}` while a round runs. Only one dispatcher, agent or daemon, runs per machine.
- The lock is created with its content in place (a temp file hard-linked to the lock path), so a starter never reads it empty.
- A second one stops before any work with exit 12 naming the holder's pid and start time.
- A lock whose pid is gone, or that holds no readable holder, is stale. It is replaced under a takeover claim (`dispatch.lock.takeover.<hash of its text>`) and only while it still holds that text, so two starters that both found it stale cannot remove each other's new lock. A claim left by a dead starter is replaced the same way, under a second claim named for its text, and only while it still holds that text. A second claim left by a crash must be removed by hand (the error names it).
- The holder removes it when the round ends, only while it is still its own.
- A pid reused by another process after a crash keeps the lock until that process ends: remove the file by hand.
- The lock covers only `dispatch`. The skill's own `wait` and `run` loop takes none: `wait` and `run` are also the children `dispatch` starts, so a lock in them would refuse dispatch's own runs. **Never run `dispatch` beside that loop**: `--sweep` forces in-progress entries a live loop may be reviewing. The review-loop skill no longer has that loop.
