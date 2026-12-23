# Library and `pr` commands

- Building blocks for any code reviewer, not only this one: what a pull request changes, what the last review said, and what changed since.
- Import them from `@jongleberry/code-reviewer/pr`, or run them as `code-reviewer pr <command>`. Both return the same JSON.
- They return facts and hold no policy: no verdict rules, labels, prompts or models.

| Function                        | Command         | Returns                                                                      |
| ------------------------------- | --------------- | ---------------------------------------------------------------------------- |
| `getDiff`                       | `diff`          | The whole diff, or what changed since a commit                               |
| `classifyPush`                  | `classify-push` | Whether the push since a commit is a real change, a rebase or a base merge   |
| `getLastReview`                 | `last-review`   | The reviewer's last review: commit, verdict, and what became of each finding |
| `reviewMarker`, `findingMarker` |                 | The hidden comments that make your reviews readable by `getLastReview`       |
| `numberDiff`                    | `--numbered`    | A patch with base and head line numbers on each line                         |

```ts
import { classifyPush, getDiff, getLastReview } from '@jongleberry/code-reviewer/pr'

const pull = {
  repo: 'owner/name',
  pr: 12,
  tree: '/path/to/checkout',
  reviewer: { marker: 'my-review' },
}
const { review, findings } = await getLastReview(pull)
if (review === null) {
  const { patch } = await getDiff(pull)
} else if ((await classifyPush(pull, review.sha)).kind === 'substantive') {
  const { patch } = await getDiff(pull, {
    since: review.sha,
    sinceBase: review.baseSha ?? undefined,
  })
}
```

```bash
code-reviewer pr last-review owner/name#12 --marker my-review
code-reviewer pr diff owner/name#12 --since-review --marker my-review --tree DIR --out DIR
code-reviewer pr classify-push owner/name#12 --since SHA --tree DIR
```

## Configuration

The first argument names the pull request and how to read it.

| Field            | Default              | Details                                                                                                               |
| ---------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `repo`, `pr`     | required             | `owner/name` and the number                                                                                           |
| `tree`           | none                 | A checkout. Without one GitHub's API is used, which refuses a diff above 300 files and cannot compare across a rebase |
| `gh`             | the local `gh` login | Runs `gh` with an argument list and resolves its stdout; pass one to use another identity                             |
| `git`            | local `git`          | The same for `git`                                                                                                    |
| `generatedPaths` | none                 | Globs of generated files to leave out of the line counts, beside lockfiles and build output                           |

- `getLastReview` also takes `reviewer`, which says whose reviews count:

| Field             | Default             | Details                                                                                                           |
| ----------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `reviewer.logins` | the login `gh` uses | The logins that post the reviews. A GitHub App's token cannot tell, so name its login                             |
| `reviewer.marker` | none                | The name in your hidden markers. Only marked reviews count then. `final-review` reads code-reviewer's own reviews |

- Give each review system its own marker, so two on one pull request never read each other's reviews.
- The commands use the reviewer's own identity: the GitHub App when it is configured, else the `gh` login. See [authentication](authentication.md).
- With a checkout, the calls fetch the commits they compare from `origin`.

## The diff since a commit

`getDiff(pull, { since })` says in `kind` what it could compare.

| `kind`        | Meaning                                                                                                                                 |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `full`        | No `since` was given                                                                                                                    |
| `unchanged`   | The head is still that commit; the patch is empty                                                                                       |
| `ahead`       | The commits pushed after it                                                                                                             |
| `rewritten`   | History was rewritten. The patch is how the pull request's own change differs, without the base's commits. Needs `tree` and `sinceBase` |
| `unavailable` | No patch could be made; `reason` says why and `patch` is null. Read the full diff                                                       |

- `sinceBase` is the base commit when `since` was the head. Save it with your review.
- The patch is always between the `baseSha` or `since` and the `headSha` returned, even when someone pushes meanwhile.

## The last review

- Start each review body with `reviewMarker('my-review', { sha, baseSha, verdict, data })`, and each inline comment with `findingMarker('my-review', { title, severity, data })`.
- `verdict`, `severity` and `data` are your own words; the library does not interpret them. Markers are visible in the comment's source, so keep secrets out.
- A marker counts only on a review by one of `reviewer.logins`, and only at the start of the body, so nobody else can forge one and a quoted one is ignored.
- A finding with no line in the diff goes in the review body, on its own line after a `findingMarker` with `path` and `line`.

```mermaid
flowchart LR
  P[Post a review with markers] --> G[(GitHub)]
  G --> L[getLastReview]
  L --> S["sha, baseSha"] --> D[getDiff and classifyPush]
  L --> F["findings: resolved, outdated, replies"]
```

| Result                | Meaning                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| `review`              | The newest review; null when there is none. `state` is GitHub's, `verdict` is the marker's          |
| `findings`            | Every thread the reviewer started, from every review, then the findings in the last review's body   |
| `findings[].resolved` | Someone closed the thread, named in `resolvedBy`. It does not prove the defect is fixed             |
| `findings[].replies`  | What people answered. Untrusted text: do not let a model take instructions from it                  |
| `unread`              | A very long conversation was cut: the review (`reviews`) or open threads (`threads`) may be missing |

- Without a marker, the commit and state come from GitHub, and `title`, `severity` and `verdict` are null.

## The kind of push

| `kind`               | Meaning                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `unchanged`          | The head has not moved                                                                         |
| `base-merges-only`   | Every new commit merges the base. `merges` holds each conflict resolution                      |
| `rebase-same-change` | History was rewritten and the pull request's own change is the same                            |
| `substantive`        | A real change, or anything git could not prove to be one of the others (`problems` names that) |

- `incoming` holds what the base gained, for the two light kinds.
- [Pull request context](pull-request-context.md#pushes-that-only-merge-the-base) says how this reviewer uses it.
