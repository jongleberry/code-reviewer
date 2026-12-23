import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { runGit, splitRepo } from '../gh-cli/index.mts'
import {
  classifyPush,
  getDiff,
  getLastReview,
  type LastReview,
  type PullConfig,
} from '../pr/index.mts'
import type { ReviewDeps } from './deps.mts'
import { parsePullRef } from './final-review-ref.mts'

export const PR_USAGE = `code-reviewer pr diff PR [--since SHA [--since-base SHA] | --since-review] [--numbered] [--tree DIR] [--generated GLOB]... [--out DIR]
code-reviewer pr classify-push PR (--since SHA | --since-review) --tree DIR
code-reviewer pr last-review PR [--marker NAME] [--login LOGIN]...

  PR is owner/repo#N, a pull request URL, or N with --repo owner/name.
  Each command prints one JSON object. See docs/library.md for the fields.

  diff            the pull request's diff, or what changed since a commit
  classify-push   whether the push since a commit is a real change, a rebase or a base merge
  last-review     the reviewer's last review: its commit, verdict and findings, with what became of each

  --since SHA       the commit to compare with, such as the last reviewed head
  --since-base SHA  the base when that commit was the head; a diff across a rebase needs it
  --since-review    compare with the commit and base of the last review
  --marker NAME     the reviewer's name in its hidden markers; final-review reads this reviewer's own.
                    Without it every review of the login counts
  --login LOGIN     a login that posts the reviews; default: the login this command uses
  --numbered        start each patch line with its base and head line numbers
  --tree DIR        a checkout of the repository; without one GitHub's API is used
  --generated GLOB  more generated files to leave out of the line counts
  --out DIR         write diff.json and diff.patch there, and print only their paths
`

type PrValues = {
  repo?: string | undefined
  since?: string | undefined
  'since-base'?: string | undefined
  'since-review'?: boolean | undefined
  marker?: string | undefined
  login?: string[] | undefined
  numbered?: boolean | undefined
  tree?: string | undefined
  generated?: string[] | undefined
  out?: string | undefined
}

const print = (value: unknown) => void process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)

type Since = { sha: string | undefined; base: string | undefined }

async function diff(
  config: PullConfig,
  since: Since,
  values: PrValues,
  deps: ReviewDeps,
): Promise<void> {
  const found = await getDiff(config, {
    since: since.sha,
    sinceBase: since.base,
    numbered: values.numbered,
  })
  if (values.out === undefined) return print(found)
  const out = resolve(values.out)
  mkdirSync(out, { recursive: true })
  const { patch, ...rest } = found
  const patchFile = patch === null ? null : join(out, 'diff.patch')
  if (patchFile !== null) deps.writeFile(patchFile, patch as string)
  const file = join(out, 'diff.json')
  deps.writeFile(file, `${JSON.stringify({ ...rest, patchFile }, null, 2)}\n`)
  print({ kind: found.kind, file, patchFile })
}

const ACTIONS = ['diff', 'classify-push', 'last-review'] as const
const isAction = (value: string | undefined): value is (typeof ACTIONS)[number] =>
  ACTIONS.some((action) => action === value)

async function sinceOf(values: PrValues, lastReview: () => Promise<LastReview>): Promise<Since> {
  if (values['since-review'] !== true) return { sha: values.since, base: values['since-base'] }
  if (values.since !== undefined) throw new Error('give --since or --since-review, not both.')
  const { review } = await lastReview()
  if (review === null) throw new Error('no earlier review was found: read the full diff.')
  return { sha: review.sha, base: values['since-base'] ?? review.baseSha ?? undefined }
}

/** `code-reviewer pr`: the functions of `src/pr` as commands, with the reviewer's own GitHub login. */
export async function runPrCommand(args: string[], deps: ReviewDeps): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    strict: true,
    allowPositionals: true,
    options: {
      help: { type: 'boolean' },
      repo: { type: 'string' },
      since: { type: 'string' },
      'since-base': { type: 'string' },
      'since-review': { type: 'boolean' },
      marker: { type: 'string' },
      login: { type: 'string', multiple: true },
      numbered: { type: 'boolean' },
      tree: { type: 'string' },
      generated: { type: 'string', multiple: true },
      out: { type: 'string' },
    },
  })
  if (values.help === true) {
    process.stdout.write(PR_USAGE)
    return 0
  }
  const [action, ref, ...extra] = positionals
  if (!isAction(action) || ref === undefined || extra.length > 0) {
    throw new Error('give one command and one pull request; see code-reviewer pr --help.')
  }
  const target = parsePullRef(ref, values.repo)
  const { owner, name } = splitRepo(target.repo)
  const config = {
    ...target,
    tree: values.tree,
    gh: deps.runner(owner, name),
    git: runGit,
    generatedPaths: values.generated,
  }
  const lastReview = async () => {
    const logins = values.login ?? [...(await deps.createPrepareIo(target).trusted())]
    return getLastReview({ ...config, reviewer: { logins, marker: values.marker } })
  }
  if (action === 'last-review') {
    print(await lastReview())
    return 0
  }
  const since = await sinceOf(values, lastReview)
  if (action === 'diff') {
    await diff(config, since, values, deps)
    return 0
  }
  if (values.tree === undefined || since.sha === undefined) {
    throw new Error('pr classify-push needs --tree, and --since or --since-review.')
  }
  print(await classifyPush({ ...config, tree: values.tree }, since.sha))
  return 0
}
