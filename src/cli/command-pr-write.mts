import { postReview, replyToThread, resolveThreads, type PullConfig } from '../pr/index.mts'
import { assertReview } from '../pr/review-input.mts'
import type { ReviewDeps } from './deps.mts'

export const PR_WRITE_USAGE = `code-reviewer pr post PR --marker NAME --review FILE [--login LOGIN]... [--dry-run]
code-reviewer pr reply PR --thread ID --body-file FILE
code-reviewer pr resolve PR --thread ID...

  post            posts a review from a JSON file, with its findings on their lines. Nothing is posted
                  when the head is no longer the \`sha\` in the file
  reply           replies in a review thread
  resolve         resolves review threads

  --review FILE     { sha, body, event, findings: [{ path, line, body, ... }], ... }; see docs/library.md
  --dry-run         print what would be posted, and post nothing
  --thread ID       a \`threadId\` from last-review or context
`

export type PrWriteValues = {
  marker?: string | undefined
  review?: string | undefined
  'dry-run'?: boolean | undefined
  thread?: string[] | undefined
  'body-file'?: string | undefined
}

export const WRITES = ['post', 'reply', 'resolve'] as const

/** Runs one command that writes to the pull request, and returns what to print. */
export async function runPrWrite(
  action: (typeof WRITES)[number],
  config: PullConfig,
  values: PrWriteValues,
  // Read only when posting: a reply needs no login lookup.
  logins: () => Promise<string[]>,
  deps: Pick<ReviewDeps, 'readFile'>,
): Promise<object> {
  const { marker, review: file, thread: threads = [] } = values
  if (action === 'post') {
    if (marker === undefined || file === undefined) {
      throw new Error('pr post needs --marker and --review.')
    }
    const review: unknown = JSON.parse(deps.readFile(file))
    assertReview(review)
    const reviewer = { logins: await logins(), marker }
    return postReview({ ...config, reviewer }, review, { dryRun: values['dry-run'] })
  }
  const [thread, ...more] = threads
  if (thread === undefined) throw new Error(`pr ${action} needs --thread.`)
  if (action === 'resolve') return { resolved: await resolveThreads(config, threads) }
  const bodyFile = values['body-file']
  if (bodyFile === undefined || more.length > 0) {
    throw new Error('pr reply needs one --thread and a --body-file.')
  }
  await replyToThread(config, thread, deps.readFile(bodyFile))
  return { replied: thread }
}
