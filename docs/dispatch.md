# One round of the loop: `dispatch`

```bash
code-reviewer dispatch --owner LOGIN[,LOGIN...] [--sweep] [--timeout 2h] [--cursor-name NAME]
                       [--ignore-sender LOGIN]... [--label NAME]...
```

- The review loop's dispatch rules in one deterministic command, shared by the agent loop ([review-loop skill](../skills/review-loop/SKILL.md)) and a daemon.
- Both modes are supported (owner decision, 2026-12-19, [#639](https://github.com/jongleberry/code-reviewer/issues/639)).
- Flags other than `--sweep` are [`wait`](wait.md)'s and are passed to it.

```mermaid
flowchart TD
  Lock[Take the machine lock] -->|Held by a live process| Refuse[Refuse, exit 12]
  Lock --> Mode{--sweep?}
  Mode -->|Yes| Queue[Read the queue]
  Mode -->|No| Wait[wait]
  Wait -->|Requests| Runs
  Wait -->|Gap or outage| Queue
  Wait -->|Exit 12| Stop[Configuration problem, exit 12]
  Queue --> Runs[run each request]
  Runs -->|Exit 13| Retry[Retry once]
  Retry --> Outbox
  Runs --> Outbox[One outbox file per run]
  Outbox --> Status[Print the status line]
```

## Rules

| Rule             | What it does                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Concurrency      | At most 3 runs at once, each on a different pull request.                                                                                                                                         |
| Stacks           | The requested members of one stack run one at a time, bottom-up. Members nobody requested never run. Stack order comes from `queue`, read when more than one request is waiting.                  |
| Hold mode        | A request parked under `--post hold` runs with `--post hold`.                                                                                                                                     |
| Retry            | A run that exits 13 runs once more, unless a usage limit parked it (`usageLimit`) or it may have posted (`reason` says so). A retry that fails or exits 11 is a failure for a person.             |
| Configuration    | A run that exits 12 stops new runs in the round.                                                                                                                                                  |
| Gap or outage    | After a `gap` or a hook-harness outage (`wait` exit 13) the queue is swept. It takes `requested` entries and `held` ones this machine has no review for (`run` declines a current hold, exit 11). |
| `--sweep`        | Start-up: sweeps instead of waiting, and also takes `in-progress` entries an earlier session abandoned, with `run --force`.                                                                       |
| Post-merge       | A merged pull request is reviewed as any other. Findings or questions in the posted review are listed for the session to send to the supervisor; an approve is routine.                           |
| Message requests | Not handled: a requester's message and its `--focus` file stay in agent mode. A daemon takes label requests only; `requestFocus` supplies their focus points.                                     |

## Status line

- It is one short JSON line on stdout; the content is in the outbox.
- Fields: `{outcome, exitCode, source, ran, posted, attention, problems, gap, timedOut, outage}`.

| Exit | `outcome`   | Meaning                                                                                  |
| ---- | ----------- | ---------------------------------------------------------------------------------------- |
| 0    | `done`      | The round finished and nothing needs a person (a round of replies handled counts too)    |
| 10   | `attention` | `attention` lists work for a person                                                      |
| 11   | `idle`      | `wait` timed out and nothing ran                                                         |
| 12   | `error`     | A configuration problem, including another dispatcher holding the lock, named in `error` |
| 13   | `error`     | An unexpected failure; `error` says what                                                 |

## What needs a person

- `attention` is `[{kind, repo, pr, reason, outbox}]`. A routine post adds nothing.

| `kind`                | When                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| `held`                | A run exited 10: a rule matched, `--post hold`, or a safeguard                                      |
| `failed`              | A run exited 13 again after its retry, may have posted, a retry exit 11, or the queue is unreadable |
| `usage-limit`         | A harness's usage limit parked the request until `parkedUntil`; say it once                         |
| `configuration`       | A run or `wait` exited 12, or the machine lock is held                                              |
| `flagged`             | A posted review carries `attention` lines (a `notify` flag, an incomplete read, a local `gh` login) |
| `problems`            | A posted review reports `problems` (for example a harness timeout) and nothing else                 |
| `post-merge-findings` | A post-merge review has findings or questions                                                       |
| `reply-held`          | A `replies` run that `wait` made is held                                                            |
| `reply-failed`        | A `replies` run that `wait` made failed                                                             |

## Outbox

- `outbox/` in the [state directory](tracker.md): one file per finished run, `<UTC time>-run-<owner>_<repo>-<pr>.json`, holding `{attempts, line}` where `line` is `run`'s [JSON line](run.md#the-json-line).
- A reply attention from `wait` is one file, `<time>-<kind>-<repo>-<pr>.json`, with the `wait` entry.
- `attention[].outbox` is the path. Nothing prunes the directory.

## Machine lock

- `dispatch.lock` in the state directory holds `{pid, startedAt}` while a round runs. Only one dispatcher, agent or daemon, runs per machine.
- A second one stops before any work with exit 12 naming the holder's pid and start time.
- A lock whose pid is gone, or that holds no readable holder, is stale and is replaced.
- The holder removes it when the round ends, only while it is still its own.
- A pid reused by another process after a crash keeps the lock until that process ends: remove the file by hand.
