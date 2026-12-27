# Pull request context

- What `prepare` works out about a pull request beyond its diff, and how the review uses it.

## Stacks

- A PR stacks on another open PR when its base matches that PR's head.
- `prepare` walks up to ten hops each way through open PRs in the repository.

| File                      | Contents                                                           |
| ------------------------- | ------------------------------------------------------------------ |
| `stack.json`              | Stack and any `diffSkipped` entries                                |
| `stack/<number>/INDEX.md` | Index beside one numbered patch per changed file for each later PR |
| `plan.json`               | `stack` summary                                                    |

- Read patches with git from local `--tree`, otherwise via API.
- Skip the index and record `diffSkipped` when a later diff exceeds 20 MB or the API refuses it.
- Pillars and the verifier judge each finding against the top of the stack: a defect a later member fixes stays, when it reaches the verifier, as a `low` finding whose body starts with `Fixed in #N:` (a pillar may also leave such a defect out).
- `report.md` and `report.json` show the members, the position, and the root base, noting an off-base stack (root base is not the default branch) or a stale base (no open pull request has it as head).
- `queue` rows of a stacked pull request carry `stack: {root, position, size}` and are ordered bottom-up.
- A flat pull request is unchanged.

## Pushes that only merge the base

- When a pull request that was already reviewed gets a new head, `prepare` classifies the push with git in the `--tree` checkout and writes `push.json`: `base-merges-only` (every new commit merges the base), `rebase-same-change` (history was rewritten but the pull request's own change against the base is the same), or `substantive`.
- The first two get a light review of the merge resolutions (`git show --remerge-diff`, so git 2.36 or newer) or the range-diff, and of whether what came in from the base breaks the pull request's change; the base's own commits are not judged.
- The reviewer runs no custom merge driver (`merge=<name>` in `.gitattributes`, `merge.<name>.driver` in git's config): the merge is re-created with git's text merge, so the result does not depend on which driver programs a machine has.
  - What a driver settled and the text merge cannot shows as part of the resolution.
  - A driver name that holds `=` cannot be overridden, so no resolution is read and the reason is in `problems`.
  - The comparison of the own change after a rewrite merges the same way. Such a name makes that comparison unavailable, with the reason in `problems`.
- `incoming/INDEX.md` lists what the base changed and stays under [`MAX_INCOMING_INDEX_BYTES`](../src/review/incoming-index.mts), so a large base merge cannot push it past what a harness reads.
  - It lists the files the pull request also changed first, then the files in the same directories, then the rest.
  - When not every file fits, the rest are counted by directory. Every patch stays in `incoming/`.
- A clean merge is as cheap as light gets, and a resolution a person wrote is never skipped.
- A resolution that drops one side's change, keeps both when one replaced the other, or edits a generated file by hand is a finding.
- Anything git cannot answer is `substantive`, with the reason recorded in `problems`.
- `report.md` shows the kind and the merges checked.
- A rewrite whose own change differs is `substantive` too, but `prepare` also measures how the own diff changed, and a small change is reviewed as a follow-up of that difference instead of in full; see "Follow-ups build on this machine's last review" in [review](review.md).

- The same light review runs when this machine finished a review of an earlier head and never posted it (the head moved before the post, or a person held it), and the pull request has no posted review.
- The baseline is the newest tracker row in state `failed` or `reviewed` for the pull request whose run directory holds `complete.json` naming that head, a parsable `review.json` and `verifier.json`; a run that stopped partway, hit the cost ceiling or was interrupted never has `complete.json`.
- `prepare` classifies the push from that head with the same git inspection.
- A light push (`base-merges-only` or `rebase-same-change`) is a light review and writes `push.json`.
- A `substantive` push, or anything git cannot answer, is a full review that still carries the earlier review: the author has seen none of it, so no `push.json` is written and the review stays a whole review of the pull request, not a follow-up scoped to the push.
- Without a checkout the push cannot be classified and nothing is carried.
- `earlier.json` carries the earlier findings and questions and the kind of push: they follow the pillars' findings as verifier input, with the evidence that still holds, and the verifier re-checks each against the new head (it may be fixed, moved or changed by a substantive push), keeps it, merges it or drops it with a reason.
- Nothing was posted, so the output is the whole review of the new head.
- No GitHub call is added.
- When a review was posted and this machine later finished a newer one that was never posted (its tracker run started after the last time this machine posted that head, which includes a later held run of the posted head itself; one older than that, or a posted review this machine has no row for, is ignored), the follow-up is unchanged: `push.json`, the threads and `fixedThreadIds` are measured against the posted review, the one the author saw.
- `earlier.json` also carries the unposted review, with the kind of push from its own head when the checkout can tell (none otherwise), and its findings are extra verifier input with no thread.
- The verifier keeps, merges (with a duplicate, including an open thread's finding) or drops each against the head.
- A posted review always takes precedence.

## Dead bases and carried commits

- A stacked pull request often outlives its base: the parent merges, its branch is deleted, and the child still targets it, so its diff holds the parent's changes.
- `prepare` asks the `--tree` checkout which commits of the pull request already exist in the default branch (same commit, same patch as `git cherry` sees it, or, for a squash merge, merging the commits there changes nothing, which needs git 2.41 or newer), in a parent of the stack, or in an older open pull request, and whether the base branch still exists (`git ls-remote`) or was merged (one pull request lookup).
- It writes `carried.json` only when it found something.
- A file is listed as changed only by carried commits when, in addition, each merge commit matches git's automatic merge of its parents there. That comparison needs git 2.41 or newer.
- When git cannot make it (an older git, or a merge git cannot redo), a range with such a merge lists no file, so the second look skips none; the carried commits and the base branch are still reported, with the reason in `problems`.
- The pillars and the verifier are told which commits and files are carried and raise no finding on them; the review posts one note, for example that the base branch was merged and the pull request should be retargeted, and `report.md` and `explain` show it too.
- The note is informational and never changes the verdict.
- Anything that cannot be proved, including a missing checkout, is treated as the pull request's own and reviewed in full, with the reason in `problems`.

## Dependencies

- `prepare` reads the pull request description and the full commit messages (`git log`, with the headlines as the fallback) for phrases that make another pull request or issue a precondition ("depends on", "requires", "after #N", "blocked by", cross-repository references and URLs; the phrase has to lead up to the reference in the same sentence, not merely share its line), adds the pull requests below this one in its stack, and asks GitHub once for the state of each (open, merged, closed).
- The result is `dependencies.json`, written only when something was found.
- A reference to a private repository from a public one is not read; its state is `unknown` and `problems` says why.
- The verifier adds implied dependencies it can see in the diff (an unreleased package version, another service's API, schema, flag or infrastructure) with the state `unknown`; it cannot know a state.
- The list appears as `dependencies` in `review.json` and `report.json`, as a "Depends on" section in the posted review only for dependencies that have not merged, and in `explain`.
- It is informational: it never changes the verdict.

## Linked issues

- `context.md` quotes the issues a pull request closes.
- For other issues in the description, `prepare` treats bare `#N` references and common phrases such as `see #4` and `fixes #4` as local.
- An explicit reference such as `owner/repo#9` or a GitHub issue URL identifies its own repository.
- For shorthand such as `Orbit #7`, an extra GraphQL call checks candidate repositories in one batch, up to [`MAX_REPOSITORY_PROBES`](../src/review/links-issues.mts) owner/name pairs.
- The reviewed owner takes priority, followed by owners named in explicit issue or pull request references in the description.
- Only a confirmed miss advances to the next owner.
- The first match wins.
- A failed or malformed lookup leaves that name unresolved and records a problem, so a lower-priority repository or a local issue cannot supply unrelated context.
- Without a match, `prepare` skips capitalized names and names containing digits, dots, hyphens or underscores.
- It treats plain lowercase words as prose and keeps the issue local.
- One GraphQL call fetches the selected issues, subject to the [issue and body limits](../src/review/links-issues.mts).
- `prepare` quotes them as untrusted text in `context.md` and writes `issues.json` only when it read an issue.
- The verifier checks the change against what each issue asks.
- Pull requests are omitted.
- Unreadable issues and private issues linked from a public repository are omitted with a note in `problems`.

## Documentation the change may leave stale

- With a `--tree` checkout, `prepare` searches the checkout's Markdown files for the names of the changed source files and writes the matching lines to `docs.md`.
- The verifier gets them as a prompt section and, in the congruence pillar, compares each line that states behavior with the patches: a line the change makes false is a finding on the document.
- The search is one `git grep` with no model call.
- A name is the stem of a changed source file with two or more words (`follow-context`); tests, stories, data files and generated files give no name.
- It matches the words joined by a hyphen, an underscore or a space, in any case.
- Files the change edits, ignored files and anything under a `generated` directory are left out, and the list is capped per name.
- It is a text search, so a listed line may be unrelated and a document that describes the behavior without naming the file is not found.
- A search that fails is recorded in `problems` and the review goes on.
- Without a checkout, or with no match, there is no file and no list in the prompt.
