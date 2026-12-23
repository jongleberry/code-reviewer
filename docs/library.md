# Library and `pr` commands

- Building blocks for any code reviewer, not only this one: what a pull request changes, and what changed since the last review.
- Import them from `@jongleberry/code-reviewer/pr`, or run them as `code-reviewer pr <command>`. Both return the same JSON.
- They return facts and hold no policy: no verdict rules, labels, prompts or models.

| Function       | Command         | Returns                                                                    |
| -------------- | --------------- | -------------------------------------------------------------------------- |
| `getDiff`      | `diff`          | The whole diff, or what changed since a commit                             |
| `classifyPush` | `classify-push` | Whether the push since a commit is a real change, a rebase or a base merge |
| `numberDiff`   | `--numbered`    | A patch with base and head line numbers on each line                       |

```ts
import { classifyPush, getDiff } from '@jongleberry/code-reviewer/pr'

const pull = { repo: 'owner/name', pr: 12, tree: '/path/to/checkout' }
const push = await classifyPush(pull, lastReviewedSha)
if (push.kind === 'substantive') {
  const { patch, paths } = await getDiff(pull, { since: lastReviewedSha })
}
```

```bash
code-reviewer pr diff owner/name#12 --since SHA --tree DIR --out DIR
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

## The kind of push

| `kind`               | Meaning                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `unchanged`          | The head has not moved                                                                         |
| `base-merges-only`   | Every new commit merges the base. `merges` holds each conflict resolution                      |
| `rebase-same-change` | History was rewritten and the pull request's own change is the same                            |
| `substantive`        | A real change, or anything git could not prove to be one of the others (`problems` names that) |

- `incoming` holds what the base gained, for the two light kinds.
- [Pull request context](pull-request-context.md#pushes-that-only-merge-the-base) says how this reviewer uses it.
