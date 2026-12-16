import { readFileSync } from 'node:fs'
import { vi, type Mock } from 'vitest'

import type { ReviewDeps } from '../cli/deps.mts'
import type { PrConversation } from '../review/context-query.mts'
import type { ListedReview } from '../review/github.mts'
import type { LabelIo, PrepareIo, ReviewIo } from '../review/index.mts'
import { parseRepoConfig, NO_CONFIGS, type RepoConfigs } from '../review/rules/config.mts'
import { createTrackerIo } from '../tracker/io.mts'
import type { TrackerIo } from '../tracker/types.mts'
import { DEFAULT_RULE_PLUGINS } from '../review/plugins.mts'
import { createChecks, fakeGh } from './fake-checks.mts'

type Mocked<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? Mock<(...args: A) => R> : never
}

export const HEAD = 'a'.repeat(40)
export const APP = 'reviewer[bot]'
export const DESCRIPTION = 'd'.repeat(64)

export type FakeOptions = {
  stateDir: string
  labels?: string[]
  /** Review bodies by the trusted App, oldest first. */
  reviews?: string[]
  plugins?: string[]
  /** Machine config problems to report, as a config file text that fails to parse. */
  ownerConfig?: unknown
  authMode?: 'app' | 'gh'
  loginError?: string
  postFails?: boolean
  /** The post succeeds but the review list never shows it. */
  unconfirmed?: boolean
  trackerPostedFails?: boolean
  /** The head the held label was placed on, as the timeline says. */
  heldHead?: string
  heldHeadFails?: boolean
  /** Who added the request label, as the timeline says. */
  labeledBy?: string | undefined
  /** The pull request has merged. */
  merged?: boolean
  /** The hash of the pull request's title and description now; `DESCRIPTION` when absent. */
  description?: string
  /** The pull request conversation, for a request that carries a check list. */
  conversation?: PrConversation
  /** Every write of a check run or commit status fails with this message. */
  checkWritesFail?: string
  /** The earlier reviews were posted before the check existed: the head has no check run. */
  legacyHead?: boolean
  /** The check at the head is a run left open by a post that did not finish. */
  openCheck?: boolean
}

/** Dependencies for `run`: GitHub and `claude` are fakes; the tracker and files are real, under `stateDir`. */
export function fakeDeps(options: FakeOptions) {
  const labels = [...(options.labels ?? [])]
  const labelIo: Mocked<LabelIo> = {
    labels: vi.fn(async () => [...labels]),
    // A label is on a pull request once, however often it is added.
    add: vi.fn(async (names, replyBlockers) => {
      labels.push(...names.filter((name) => !labels.includes(name)))
      if (replyBlockers) return async () => undefined
    }),
    heldHead: vi.fn(async () => {
      if (options.heldHeadFails === true) throw new Error('timeline unavailable')
      return { head: options.heldHead, placements: 1 }
    }),
    labeledBy: vi.fn(async () => options.labeledBy),
    remove: vi.fn(async (name) => {
      labels.splice(labels.indexOf(name), 1)
    }),
  }
  const listed: ListedReview[] = (options.reviews ?? []).map((body, index) => ({
    id: index + 1,
    url: `https://github.example/review/old-${index + 1}`,
    body,
    author: APP,
  }))
  const io: Mocked<ReviewIo> = {
    headSha: vi.fn(async () => HEAD),
    descriptionHash: vi.fn(async () => options.description ?? DESCRIPTION),
    diff: vi.fn(),
    listFiles: vi.fn(async () => []),
    listReviews: vi.fn(async () => listed),
    standingReviews: vi.fn().mockResolvedValue([]),
    dismissReview: vi.fn(),
    pullAuthor: vi.fn(async () => 'dev'),
    trustedAuthors: vi.fn(async () => new Set([APP])),
    isMerged: vi.fn(async () => options.merged === true),
    postReview: vi.fn(async (review) => {
      if (options.postFails === true) throw new Error('GitHub is down')
      const id = listed.length + 1
      const url = `https://github.example/review/${id}`
      // A review that lands is what the read-back finds; `unconfirmed` leaves it out.
      if (options.unconfirmed !== true) listed.push({ id, url, body: review.body, author: APP })
      return url
    }),
  }
  const real = createTrackerIo({ CODE_REVIEWER_STATE_DIR: options.stateDir })
  const tracker: TrackerIo = {
    ...real,
    append: (path, text) => {
      if (options.trackerPostedFails === true && text.includes('"state":"posted"')) {
        throw new Error('disk full')
      }
      real.append(path, text)
    },
  }
  const configs: RepoConfigs =
    options.ownerConfig === undefined
      ? NO_CONFIGS
      : {
          ...NO_CONFIGS,
          byOwner: new Map([
            ['acme', parseRepoConfig(JSON.stringify(options.ownerConfig), 'acme.json', 'owner')],
          ]),
          problems: parseRepoConfig(JSON.stringify(options.ownerConfig), 'acme.json', 'owner')
            .problems,
        }
  const plugins = (options.plugins ?? DEFAULT_RULE_PLUGINS).map((name) => ({
    id: `${name}@market`,
    version: '1.0.0',
  }))
  const forLabels = vi.fn(() => labelIo)
  const checks = createChecks()
  checks.failWrites = options.checkWritesFail
  // A head reviewed by an earlier run has the check that run completed, unless the test says otherwise.
  if ((options.reviews ?? []).length > 0 && options.legacyHead !== true) {
    const open = options.openCheck === true
    checks.runs.push({
      id: 1,
      name: 'Final Code Review',
      head_sha: HEAD,
      status: open ? 'in_progress' : 'completed',
      ...(open ? {} : { conclusion: 'success' }),
    })
  }
  const gh = fakeGh(checks, APP)
  const deps: Mocked<ReviewDeps> = {
    authMode: vi.fn(() => options.authMode ?? 'app'),
    checkInstallation: vi.fn().mockResolvedValue(undefined),
    authIdentity: vi.fn(async () =>
      options.loginError === undefined ? { login: APP } : { loginError: options.loginError },
    ),
    configs: vi.fn(() => configs),
    targetConfig: vi.fn(async () => ({ config: undefined, problems: [] })),
    learnings: vi.fn(),
    createIo: vi.fn(() => io),
    createLabelIo: forLabels,
    createLoginLabelIo: forLabels,
    createAnswerIo: vi.fn(),
    createPrepareIo: vi.fn(
      () =>
        ({
          conversation: async () => options.conversation,
        }) as unknown as PrepareIo,
    ),
    guideReader: vi.fn(),
    runner: vi.fn(() => gh),
    readFile: vi.fn((path) => readFileSync(path, 'utf8')),
    writeFile: vi.fn(),
    findClone: vi.fn(() => async () => undefined),
    tracker: vi.fn(() => tracker),
    listPlugins: vi.fn(),
    buildInfo: vi.fn(() => ({ running: 'b' })),
    pluginInfo: vi.fn(async () => ({
      enabled: plugins,
      installs: plugins.map((plugin) => ({
        name: plugin.id.split('@')[0] as string,
        installPath: `/plugins/${plugin.id}`,
      })),
    })),
    exec: vi.fn(async () => ''),
    progress: vi.fn(),
    references: vi.fn(),
    runBench: vi.fn(),
    runVerifierBench: vi.fn(),
    runSelectionBench: vi.fn(),
    runContextBench: vi.fn(),
    runFocusBench: vi.fn(),
  }
  return { deps, io, labels, labelIo, checks }
}

export const marker = (verdict: string, sha = HEAD) =>
  `<!-- final-review sha=${sha} verdict=${verdict} effort=high -->`

/** A marker followed by the description marker, as a review that recorded the description it read. */
export const markerWithDescription = (verdict: string, description: string, sha = HEAD) =>
  `${marker(verdict, sha)}\n<!-- final-review-description ${description} -->`
