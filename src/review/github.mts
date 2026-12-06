import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { RunTextCommand } from '../gh-cli/index.mts'
import {
  parseReviewFilesJson,
  type ReviewFile,
  type SanitizedReview,
} from '../review-payload/index.mts'
import { createGhLabelIo } from './labels.mts'
import { DEFAULT_LABELS } from './settings.mts'
import { assertPullTarget, type PullTarget } from './target.mts'
import { descriptionHash } from './markers.mts'
import { createPullView } from './pull-view.mts'
import { remembered, type SharedReads } from './shared-reads.mts'
import { resolveTrustedAuthors, type TrustedAuthors } from './trust.mts'

/** GitHub refused the request (HTTP 422), so it created nothing. */
export class ReviewRejectedError extends Error {
  constructor(message: string, options: { cause: unknown }) {
    super(message, options)
    this.name = 'ReviewRejectedError'
  }
}

/** A review state that still counts on the pull request until it is dismissed. */
export type StandingState = 'CHANGES_REQUESTED' | 'APPROVED'

export type StandingReview = {
  id: number
  body: string
  author: string | null
  state: StandingState
}

export type ListedReview = { id: number; url: string; body: string; author: string | null }

/** The GitHub reads and writes a review needs, injectable for tests. */
export type ReviewIo = {
  headSha(): Promise<string>
  /** Hash of the pull request's title and description, from the read that gives the head. */
  descriptionHash(): Promise<string>
  /** The pull request's unified diff against its base. */
  diff(): Promise<string>
  /** The changed files; given the head just verified, one read serves every `ReviewIo` that shares the memory. */
  listFiles(head?: string): Promise<ReviewFile[]>
  /** Reviews with their id, link, body and author login, oldest first. */
  listReviews(): Promise<ListedReview[]>
  /** Reviews that still request changes or approve, with their author logins, oldest first. */
  standingReviews(): Promise<StandingReview[]>
  /** Dismisses a review that requests changes or approves; GitHub requires a message. */
  dismissReview(id: number, message: string): Promise<void>
  /** The pull request author's login; undefined when GitHub reports none. */
  pullAuthor(): Promise<string | undefined>
  /** Logins whose `final-review` markers count; see `resolveTrustedAuthors`. */
  trustedAuthors(): Promise<TrustedAuthors>
  hasApprovalLabel(): Promise<boolean>
  /** True once the pull request has merged; a merged pull request is still reviewed when it asks. */
  isMerged(): Promise<boolean>
  postReview(review: SanitizedReview): Promise<string>
  addApprovalLabel(): Promise<void>
  removeApprovalLabel(): Promise<void>
}

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

/** Builds `ReviewIo` on top of the authenticated `gh` CLI. */
export function createGhReviewIo(
  target: PullTarget,
  run: RunTextCommand,
  identity: () => Promise<string | undefined> = async () => undefined,
  approvalLabel: () => Promise<string> = async () => DEFAULT_LABELS.approval,
  shared: SharedReads = {},
): ReviewIo {
  assertPullTarget(target)
  const { repo, pr } = target
  const pull = `repos/${repo}/pulls/${pr}`
  const view = createPullView(run, repo, pr)
  return {
    async headSha() {
      return (await view()).headRefOid.trim()
    },
    async descriptionHash() {
      const { title, body } = await view()
      return descriptionHash(title ?? '', body ?? '')
    },
    async diff() {
      return run(['pr', 'diff', String(pr), '-R', repo, '--color', 'never'])
    },
    async listFiles(head) {
      const read = async () =>
        parseReviewFilesJson(await run(['api', '--paginate', `${pull}/files?per_page=100`]))
      return head === undefined
        ? read()
        : remembered(shared.files, `${repo.toLowerCase()}#${pr}@${head}`, read)
    },
    async listReviews() {
      const out = await run([
        'api',
        '--paginate',
        `${pull}/reviews?per_page=100`,
        '-q',
        '.[] | {id, url: .html_url, body, author: .user.login} | @json',
      ])
      return lines(out).map((line) => JSON.parse(line) as ListedReview)
    },
    async standingReviews() {
      const out = await run([
        'api',
        '--paginate',
        `${pull}/reviews?per_page=100`,
        '-q',
        '.[] | select(.state == "CHANGES_REQUESTED" or .state == "APPROVED") | {id, body, state, author: .user.login} | @json',
      ])
      return lines(out).map((line) => JSON.parse(line) as StandingReview)
    },
    async dismissReview(id, message) {
      await run([
        'api',
        '--method',
        'PUT',
        `${pull}/reviews/${id}/dismissals`,
        '-f',
        `message=${message}`,
      ])
    },
    async pullAuthor() {
      return remembered(shared.authors, `${repo.toLowerCase()}#${pr}`, async () => {
        const out = (await run(['api', pull, '-q', '.user.login'])).trim()
        return out === '' ? undefined : out
      })
    },
    trustedAuthors: shared.trustedAuthors ?? (() => resolveTrustedAuthors(run, identity)),
    async isMerged() {
      return (await run(['api', pull, '--jq', '.merged'])).trim() === 'true'
    },
    async hasApprovalLabel() {
      const [{ labels }, label] = await Promise.all([view(), approvalLabel()])
      return labels.some(({ name }) => name === label)
    },
    async postReview(review) {
      const dir = mkdtempSync(join(tmpdir(), 'review-'))
      try {
        const file = join(dir, 'review.json')
        writeFileSync(file, JSON.stringify(review))
        const out = await run([
          'api',
          '--method',
          'POST',
          `${pull}/reviews`,
          '--input',
          file,
          '-q',
          '.html_url',
        ])
        return out.trim()
      } catch (error) {
        if (error instanceof Error && /HTTP 422/u.test(error.message)) {
          throw new ReviewRejectedError('GitHub rejected the review (HTTP 422).', { cause: error })
        }
        throw error
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    async addApprovalLabel() {
      // The issues labels endpoint creates a missing label, so no separate setup step is needed.
      await run([
        'api',
        '--method',
        'POST',
        `repos/${repo}/issues/${pr}/labels`,
        '-f',
        `labels[]=${await approvalLabel()}`,
      ])
    },
    async removeApprovalLabel() {
      // One label per request: `gh pr edit --remove-label` splits a name on commas.
      await createGhLabelIo(target, run).remove(await approvalLabel())
    },
  }
}
