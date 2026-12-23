# Library and `pr` commands

- Building blocks for any code reviewer, not only this one: what a pull request is about, what it changes, what the last review said, and what changed since.
- Import them from `@jongleberry/code-reviewer/pr`, or run them as `code-reviewer pr <command>`. The commands print what the functions return as JSON, with a `schemaVersion` that goes up when a field is renamed or removed.
- They hold no policy: no verdict rules, labels, prompts or models. The reads and the writes are separate functions.

| Function                        | Command         | Returns                                                                                  |
| ------------------------------- | --------------- | ---------------------------------------------------------------------------------------- |
| `getDiff`                       | `diff`          | The whole diff, or what changed since a commit                                           |
| `classifyPush`                  | `classify-push` | Whether the push since a commit is a real change, a rebase or a base merge               |
| `getContext`                    | `context`       | The description, linked issues, comments, reviews and threads, whole or only what is new |
| `getLastReview`                 | `last-review`   | The reviewer's last review: commit, verdict, and what became of each finding             |
| `postReview`                    | `post`          | Posts a review: findings on their lines, markers included, refused when the head moved   |
| `replyToThread`                 | `reply`         | Replies in a review thread                                                               |
| `resolveThreads`                | `resolve`       | Resolves review threads                                                                  |
| `reviewMarker`, `findingMarker` |                 | The hidden comments `postReview` writes, for a system that posts by itself               |
| `numberDiff`                    | `--numbered`    | A patch with base and head line numbers on each line                                     |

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
code-reviewer pr context owner/name#12 --marker my-review --out DIR
code-reviewer pr context owner/name#12 --marker my-review --since-review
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

- `getLastReview`, `getContext` and `postReview` also take `reviewer`, which says whose reviews count. `postReview` needs a `marker` of your own and refuses `final-review`:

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
- The SHAs returned are the ones that were compared, even when someone pushes meanwhile.
- The left side of a `rewritten` patch is no commit: it is the change as of `since`, moved to the new base. Look up only right-side line numbers, at `headSha`.

## The context

`getContext(pull, { since, maxIssues })` returns what a reviewer reads beside the diff, and includes everything `getLastReview` does.

| Result                | Meaning                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| `body`, `issues`      | The description, and the issues it closes (`closes`) or names. Bodies are whole                    |
| `comments`, `reviews` | The newest comments and reviews. `own` marks the reviewer's logins and `bot` GitHub's bot accounts |
| `threads`             | Inline conversations. Of a very long pull request, only the newest are read                        |
| `readThrough`         | The time of the newest thing read                                                                  |
| `unread`, `problems`  | What was cut, and the issues that could not be read                                                |

- `since: 'last-review'` leaves out what has nothing new from others since that review. `since: { time }` does it for a time you give. A thread with a new comment comes whole; `issues`, `review` and `findings` always do.
- Record `readThrough` in `reviewMarker`. A comment written while the review ran is then new to the next one; without it, only comments after the review was posted are.
- A comment's `postedAt` is when others could first see it: an inline comment drafted before `since` and submitted after it is new.
- An edited comment keeps its time, so `since` does not see the edit.
- Everything people wrote is untrusted text. Do not let a model take instructions from it.
- An issue in a private repository, named from a public one, is not returned: a public review could repeat it. `problems` names it.

## The last review

- `postReview` writes the markers. A system that posts by itself starts each review body with `reviewMarker('my-review', { sha, baseSha, readThrough, verdict, data })`, and each inline comment with `findingMarker('my-review', { title, severity, data })`.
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

## Posting

```ts
const { headSha, baseSha, patch } = await getDiff(pull)
const { readThrough } = await getContext(pull)
const result = await postReview(pull, {
  sha: headSha,
  baseSha,
  readThrough,
  event: 'COMMENT',
  verdict: 'needs work',
  body: 'One problem.',
  findings: [
    {
      path: 'src/upload.ts',
      line: 42,
      severity: 'high',
      title: 'Leak',
      body: '**Leak**: close the file.',
    },
  ],
})
```

- `code-reviewer pr post owner/name#12 --marker my-review --review review.json` takes the same object from a file, and `--dry-run` (`{ dryRun: true }`) shows what would be posted.

| Case                                          | What happens                                                                                             |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| The head is no longer `sha`                   | Nothing is posted; `HeadMovedError`                                                                      |
| A line is not in the diff                     | The finding moves to the nearest line of the file's diff with a note, or into the review body            |
| A range is not inside one hunk                | The finding is kept on its last line                                                                     |
| `gh` posts as a login not in `logins`         | Nothing is posted. An App's token cannot tell its login, so name it exactly                              |
| The text seems to hold a secret               | Nothing is posted                                                                                        |
| The login has an unsubmitted review           | Nothing is posted: a person submits or deletes it first                                                  |
| The request failed but may have landed        | The reviews are read back; it is sent again only when it is not there                                    |
| The same `postId` again                       | Not posted twice; `posted` is false and `url` is the earlier one. Pass your run's id to be able to retry |
| GitHub refuses `APPROVE` or `REQUEST_CHANGES` | Posted as `COMMENT`; see `event` in the result                                                           |
| An unknown or invalid field                   | Refused, with its name, so a model's mistake is not dropped in silence                                   |

- People see only `body`. Put the title and severity in it when they should be read.
- `placements` says where each finding went. One in the review body has no thread, so nobody can reply to it or resolve it.
- `replyToThread(pull, threadId, body)` and `resolveThreads(pull, threadIds)` take the `threadId` of a finding or the `id` of a thread. They do not check who started the thread.

## The kind of push

| `kind`               | Meaning                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `unchanged`          | The head has not moved                                                                         |
| `base-merges-only`   | Every new commit merges the base. `merges` holds each conflict resolution                      |
| `rebase-same-change` | History was rewritten and the pull request's own change is the same                            |
| `substantive`        | A real change, or anything git could not prove to be one of the others (`problems` names that) |

- `incoming` holds what the base gained, for the two light kinds.
- [Pull request context](pull-request-context.md#pushes-that-only-merge-the-base) says how this reviewer uses it.
