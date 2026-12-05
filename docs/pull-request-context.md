# Pull request context

What `prepare` works out about a pull request beyond its diff, and how the review uses it.

## Stacks

A pull request whose base is another open pull request's head belongs to a stack. `prepare` walks
the open pull requests of the repository (up to ten hops each way) and, for a stacked pull
request, writes `stack.json` and, for each later member, `stack/<number>/INDEX.md` with one numbered patch per
changed file beside it (taken from
the local `--tree` with git, from the API otherwise; a later member whose diff exceeds 20 MB, or
that the API refuses, gets no index and is recorded as `diffSkipped` in `stack.json`), and adds a `stack` summary to `plan.json`.
Pillars and the verifier judge each finding against the top of the stack: a defect a later member
fixes stays, when it reaches the verifier, as a `low` finding whose body starts with `Fixed in #N:`
(a pillar may also leave such a defect out). `report.md` and `report.json`
show the members, the position, and the root base, noting an off-base stack (root base is not the
default branch) or a stale base (no open pull request has it as head). `queue` rows of a stacked
pull request carry `stack: {root, position, size}` and are ordered bottom-up. A flat pull request
is unchanged.

## Pushes that only merge the base

When a pull request that was already reviewed gets a new head, `prepare` classifies the push with
git in the `--tree` checkout and writes `push.json`: `base-merges-only` (every new commit merges
the base), `rebase-same-change` (history was rewritten but the pull request's own change against
the base is the same), or `substantive`. The first two get a light review of the merge
resolutions (`git show --remerge-diff`, so git 2.36 or newer) or the range-diff, and of whether
what came in from the base breaks the pull request's change; the base's own commits are not
judged. A clean merge is as cheap as light gets, and a resolution a person wrote is never
skipped. A resolution that drops one side's change, keeps both when one replaced the other, or
edits a generated file by hand is a finding. Anything git cannot answer is `substantive`, with the
reason recorded in `problems`. `report.md` shows the kind and the merges checked.

A rewrite whose own change differs is `substantive` too, but `prepare` also measures how the own
diff changed, and a small change is reviewed as a follow-up of that difference instead of in full;
see "Follow-ups build on this machine's last review" in [review](review.md).

The same light review runs when this machine finished a review of an earlier head and never
posted it (the head moved before the post, or a person held it), and the pull request has no
posted review. The baseline is the newest tracker row in state `failed` or `reviewed` for the
pull request whose run directory holds `complete.json` naming that head, a parsable `review.json`
and `verifier.json`; a run that stopped partway, hit the cost ceiling or was interrupted never
has `complete.json`. `prepare` classifies the push from that head with the same git inspection. A light push
(`base-merges-only` or `rebase-same-change`) is a light review and writes `push.json`. A `substantive` push, or
anything git cannot answer, is a full review that still carries the earlier review: the author has seen none of it, so
no `push.json` is written and the review stays a whole review of the pull request, not a follow-up scoped to the push. Without a
checkout the push cannot be classified and nothing is carried. `earlier.json` carries the earlier findings and questions
and the kind of push: they follow the pillars' findings as verifier input, with the evidence that still holds, and the
verifier re-checks each against the new head (it may be fixed, moved or changed by a substantive push), keeps it, merges
it or drops it with a reason. Nothing was posted, so the output is the whole review of the new head. No GitHub call is
added.

When a review was posted and this machine later finished a newer one that was never posted (its tracker run started after
the last time this machine posted that head, which includes a later held run of the posted head itself; one older than
that, or a posted review this machine has no row for, is ignored), the follow-up is unchanged: `push.json`, the threads and `fixedThreadIds` are measured against the posted review,
the one the author saw. `earlier.json` also carries the unposted review, with the kind of push from its own head when the
checkout can tell (none otherwise), and its findings are extra verifier input with no thread. The verifier keeps, merges (with a
duplicate, including an open thread's finding) or drops each against the head. A posted review always takes precedence.

## Dead bases and carried commits

A stacked pull request often outlives its base: the parent merges, its branch is deleted, and the
child still targets it, so its diff holds the parent's changes. `prepare` asks the `--tree`
checkout which commits of the pull request already exist in the default branch (same commit, same
patch as `git cherry` sees it, or the same file contents, which is what a squash merge leaves), in
a parent of the stack, or in an older open pull request, and whether the base branch still exists
(`git ls-remote`) or was merged (one pull request lookup). It writes `carried.json` only when it
found something. The pillars and the verifier are told which commits and files are carried and raise
no finding on them; the review posts one note, for example that the base branch was merged and the
pull request should be retargeted, and `report.md` and `explain` show it too. The note is
informational and never changes the verdict. Anything that cannot be proved, including a missing
checkout, is treated as the pull request's own and reviewed in full, with the reason in `problems`.

## Dependencies

`prepare` reads the pull request description and the full commit messages (`git log`, with the
headlines as the fallback) for phrases that make another pull request or issue a precondition
("depends on", "requires", "after #N", "blocked by", cross-repository references and URLs; the
phrase has to lead up to the reference in the same sentence, not merely share its line), adds the
pull requests below this one in its stack, and asks GitHub once for the state of each (open, merged,
closed). The result is `dependencies.json`, written only when something was found. A reference to a
private repository from a public one is not read; its state is `unknown` and `problems` says why.
The verifier adds implied dependencies it can see in the diff (an unreleased package version,
another service's API, schema, flag or infrastructure) with the state `unknown`; it cannot know a
state. The list appears as `dependencies` in `review.json` and `report.json`, as a "Depends on"
section in the posted review only for dependencies that have not merged, and in `explain`. It is
informational: it never changes the verdict.

## Linked issues

`context.md` quotes the issues a pull request closes. `prepare` also reads the other
issues the description refers to (`See #4`, `owner/repo#9`, an issue URL; at most eight, each body
cut to 1500 characters) with one GraphQL call, quotes them in `context.md` as "Referenced issue …
(untrusted)", and writes `issues.json` only when it read any. The verifier performs the congruence
pillar and is told to hold the change to what each issue asks. A pull request, an issue that cannot
be read, and an issue in a private repository named from a public one are left out, the last two
with a note in `problems`. Issue text is untrusted data. A pull request that links no issue gets
no extra context or prompt text.

## Documentation the change may leave stale

With a `--tree` checkout, `prepare` searches the checkout's Markdown files for the names of the
changed source files and writes the matching lines to `docs.md`. The verifier gets them as a
prompt section and, in the congruence pillar, compares each line that states behavior with the
patches: a line the change makes false is a finding on the document.

The search is one `git grep` with no model call. A name is the stem of a changed source file
with two or more words (`follow-context`); tests, stories, data files and generated files give no
name. It matches the words joined by a hyphen, an underscore or a space, in any case. Files the
change edits, ignored files and anything under a `generated` directory are left out, and the
list is capped per name. It is a text search, so a listed line may be unrelated and a document
that describes the behavior without naming the file is not found. A search that fails is
recorded in `problems` and the review goes on. Without a checkout, or with no match, there is no
file and no list in the prompt.

## Dependency upgrades

With the `upgrades` setting on ([configuration](configuration.md#upgrades)) and a `--tree`
checkout, `prepare` compares `pnpm-lock.yaml` at the merge base and at the head, both from local
git. A package is picked when its version changed and it is on an auth or security path (a name
segment such as `auth`, `jwt` or `session`, or a configured glob) or it is pre-1.0 and the change
crosses a minor, direct or transitive. For each picked package it fetches the old and new
tarballs from `registry.npmjs.org`, checks them against the lockfile integrity, and writes
`upgrades/INDEX.md` and one file per package with the changelog entries between the versions and a
bounded diff of the published files. The pillars and the verifier are told the files are
untrusted data and that `NOT READ` means unknown, not clear.

No model is called. The step is bounded by constants in `src/review/upgrades/`: how many packages,
how large a tarball, how long the diff and changelog, and a time limit for the whole step. Nothing
is followed from a lockfile or a registry document: the URL is built from a validated name and
version, and redirects are refused. When the registry is unreachable, a tarball is too large or
fails its integrity check, or a lockfile cannot be read, the package is marked `NOT READ`, one
line goes to `problems`, and the review goes on. A lockfile that is new, deleted or unreadable, lockfiles past the limit, and entries that are not compared each add a `problems` line, so a review never reads as clear when nothing was analysed. A Dependabot pull request that changes only
lockfiles is approved without a model review unless this step found something, in which case it is reviewed light.

Skipped: lockfiles other than `pnpm-lock.yaml` (`package-lock.json`, `yarn.lock`, `bun.lock`),
pnpm lockfiles before version 6, packages added or removed outright, and packages that do not
resolve to the public registry. The index names what was left out.
