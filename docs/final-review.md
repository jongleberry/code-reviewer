# Final review requests

```
code-reviewer final-review request  PR... [--repo owner/name] [--json]
code-reviewer final-review withdraw PR... [--repo owner/name] [--json]
code-reviewer final-review status   PR... [--repo owner/name] [--json]
```

- An orchestrator asks for the bot's final review of a pull request with the request label (default `final-review:requested`; `labels.requested` in [configuration](configuration.md#labels-and-checkrun)).
- This command does that for many pull requests in one call, with the checks that otherwise cost a turn each.
- Each `PR` is `owner/repo#N` or a pull request URL; `#N` or `N` works with `--repo`.

It reads each pull request once (GraphQL: state, head, labels and reviews), then:

| Command    | Result line                                                       | When                                                                                                                                                                                                   |
| ---------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `request`  | `already reviewed <sha> (<state>)`                                | the reviewer's own identity (the one `auth` prints) reviewed this exact head with its review marker (a pending review, and a thread reply under the same `gh` login, do not count); nothing is changed |
| `request`  | `dismissed <sha>; a fresh review of this head needs a forced run` | the newest review of the head was dismissed; `run` still reads its marker as covering the head, so the label is not added                                                                              |
| `request`  | `skipped, closed` or `skipped, merged`                            | the pull request is no longer open                                                                                                                                                                     |
| `request`  | `re-requested`                                                    | the label was already on and the head is unreviewed: it is removed, then added, so an event fires                                                                                                      |
| `request`  | `requested`                                                       | the label is added                                                                                                                                                                                     |
| `withdraw` | `withdrawn`                                                       | the label is removed; a label that is not there is fine                                                                                                                                                |
| `status`   | `head <sha> label on\|off reviewed <state\|no>`                   | nothing is changed; the state is the reviewer's newest non-pending review of the head that carries the head's marker, `DISMISSED` included                                                             |

- The label is written through the issues labels endpoint, so a label the repository has not defined is created, and as the local `gh` login even when reviews use the GitHub App: the person or orchestrator is the requester, as with a manual `gh api` call.
- Under a `gh` login that is the reviewer's own identity, `wait` drops its own label events, so `request` first writes the same one-use record `abort --requeue` writes (and clears it if the label call fails).
- Under App auth only a review by the App itself counts as the bot's review, never a user whose login matches its slug.
- A bad configuration file for a repository stops the command (`settings invalid:`).

| Input or output     | Behavior                                                            |
| ------------------- | ------------------------------------------------------------------- |
| `--repo owner/name` | Accept short PR references                                          |
| Default             | One line per PR in input order                                      |
| `--json`            | Array of `{pr, outcome, message, headSha?, labelOn?, reviewState?}` |
| Read limits         | Newest 100 reviews and first 100 labels per PR                      |

| Exit | Result                                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Success                                                                                                                         |
| 1    | At least one `error` (bad reference or API failure). Process every PR.                                                          |
| 2    | Unreadable configuration, including an App unable to act for a repository or an unknown reviewer identity. Stop before changes. |

- No retry loop or wait.
