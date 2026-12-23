import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { runGit, splitRepo } from '../gh-cli/index.mts'
import { classifyPush, getDiff, type PullConfig } from '../pr/index.mts'
import type { ReviewDeps } from './deps.mts'
import { parsePullRef } from './final-review-ref.mts'

export const PR_USAGE = `code-reviewer pr diff PR [--since SHA [--since-base SHA]] [--numbered] [--tree DIR] [--generated GLOB]... [--out DIR]
code-reviewer pr classify-push PR --since SHA --tree DIR

  PR is owner/repo#N, a pull request URL, or N with --repo owner/name.
  Each command prints one JSON object. See docs/library.md for the fields.

  diff            the pull request's diff, or what changed since a commit
  classify-push   whether the push since a commit is a real change, a rebase or a base merge

  --since SHA       the commit to compare with, such as the last reviewed head
  --since-base SHA  the base when that commit was the head; a diff across a rebase needs it
  --numbered        start each patch line with its base and head line numbers
  --tree DIR        a checkout of the repository; without one GitHub's API is used
  --generated GLOB  more generated files to leave out of the line counts
  --out DIR         write diff.json and diff.patch there, and print only their paths
`

type PrValues = {
  repo?: string | undefined
  since?: string | undefined
  'since-base'?: string | undefined
  numbered?: boolean | undefined
  tree?: string | undefined
  generated?: string[] | undefined
  out?: string | undefined
}

const print = (value: unknown) => void process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)

async function diff(config: PullConfig, values: PrValues, deps: ReviewDeps): Promise<void> {
  const found = await getDiff(config, {
    since: values.since,
    sinceBase: values['since-base'],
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
  if ((action !== 'diff' && action !== 'classify-push') || ref === undefined || extra.length > 0) {
    throw new Error('give one command and one pull request; see code-reviewer pr --help.')
  }
  const target = parsePullRef(ref, values.repo)
  const { owner, name } = splitRepo(target.repo)
  const config = {
    ...target,
    gh: deps.runner(owner, name),
    git: runGit,
    generatedPaths: values.generated,
  }
  if (action === 'diff') {
    await diff({ ...config, tree: values.tree }, values, deps)
    return 0
  }
  if (values.tree === undefined || values.since === undefined) {
    throw new Error('pr classify-push needs --since and --tree.')
  }
  print(await classifyPush({ ...config, tree: values.tree }, values.since))
  return 0
}
