import { readFileSync } from 'node:fs'

import type { ListedReview } from '../review/github.mts'
import type { SanitizedReview } from '../review-payload/index.mts'
import { HEAD } from './conversation-fake-io.mts'

const PATCH = '@@ -1,3 +1,4 @@\n one\n+two\n three\n four'

type Behaviour = {
  headSha?: string
  /** What GitHub does with a post: throws to refuse it. Runs before the review is added. */
  onPost?: (review: SanitizedReview) => void
  /** Whether a review that threw was created all the same. */
  landsAnyway?: boolean
  /** The login `gh` uses. Absent for a GitHub App's token, which cannot tell. */
  viewer?: string
}

/** A pull request that changes `src/a.mts` lines 1 to 4 and stores what is posted. Any other call is a test failure. */
export function postableGh(behaviour: Behaviour = {}, reviews: ListedReview[] = []) {
  const sent: SanitizedReview[] = []
  const calls: string[] = []
  const gh = async (args: string[]) => {
    const path =
      args.find((arg) => arg.startsWith('repos/o/r/pulls/7')) ?? args.slice(0, 2).join(' ')
    calls.push(path)
    if (path === 'api graphql' && behaviour.viewer !== undefined) {
      return JSON.stringify({ data: { viewer: { login: behaviour.viewer } } })
    }
    if (path === 'pr view') return JSON.stringify({ headRefOid: behaviour.headSha ?? HEAD })
    if (path.includes('/files?')) {
      return JSON.stringify([{ filename: 'src/a.mts', patch: PATCH }, { filename: 'logo.png' }])
    }
    if (path.includes('/reviews?')) {
      const pending = args.some((arg) => arg.includes('PENDING'))
      return pending ? '' : reviews.map((review) => JSON.stringify(review)).join('\n')
    }
    if (path.endsWith('/reviews') && args.includes('POST')) {
      const input = args[args.indexOf('--input') + 1] as string
      const review = JSON.parse(readFileSync(input, 'utf8')) as SanitizedReview
      sent.push(review)
      const id = reviews.length + 1
      const url = `https://github.com/o/r/pull/7#r${id}`
      const land = () => reviews.push({ id, url, body: review.body, author: 'my-bot' })
      try {
        behaviour.onPost?.(review)
      } catch (error) {
        if (behaviour.landsAnyway === true) land()
        throw error
      }
      land()
      return url
    }
    throw new Error(`unexpected gh ${args.join(' ')}`)
  }
  return { gh, sent, reviews, calls }
}
