import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import {
  instructionPaths,
  isInstructionPath,
  policyPaths,
  referencePaths,
  skillPaths,
} from './collect.mts'
import type { RepoConfigs } from './config.mts'
import { stageChangelogs } from './changelogs.mts'
import { stageLinks } from './stage-links.mts'
import { renderIndex, type Staged } from './index-render.mts'
import type { Clone } from './linked-code.mts'
import type { RuleReader } from './reader.mts'
import { classify, clearStagedRules, copy, listAll, type Files } from './stage-files.mts'
import { checkTools, detectStaticChecks, type StaticCheck } from './static-checks.mts'

export type StageInput = {
  changedPaths: readonly string[]
  diff: string
  github?: { url: string; token(): Promise<string | undefined> }
  readBase?: RuleReader['read']
  readHead?: RuleReader['read']
  repo?: { reader: RuleReader; refLabel: string }
  /** The reviewed repository's `owner/name`, when known. */
  repoId?: string
  configs?: RepoConfigs
  /** Candidate clones with `owner/name` when the origin is known. */
  related: {
    name: string
    repo?: string
    reader: RuleReader
    refLabel: string
    clone?: Clone
    codeHint: string
    stageCode: boolean
  }[]
  missing: string[]
}

export type StageResult = {
  /** Files written, relative to `out`. */
  written: string[]
  unreadableInstructions?: string[]
  warnings?: string[]
  repositoryRulesIncomplete?: true
  digest: string
  related: string[]
  /** Repositories configured as consuming what this change touches. */
  consumers: string[]
  /** The static checks the reviewed repository configures at its root, by tool name. */
  checks: string[]
  missing: string[]
}

export type RuleSummary = Pick<
  StageResult,
  | 'unreadableInstructions'
  | 'related'
  | 'consumers'
  | 'checks'
  | 'missing'
  | 'warnings'
  | 'repositoryRulesIncomplete'
>

export const ruleSummary = (stage: StageResult): RuleSummary => ({
  related: stage.related,
  ...(stage.unreadableInstructions && { unreadableInstructions: stage.unreadableInstructions }),
  ...(stage.repositoryRulesIncomplete && { repositoryRulesIncomplete: true }),
  consumers: stage.consumers,
  checks: stage.checks,
  missing: stage.missing,
  ...(stage.warnings && { warnings: stage.warnings }),
})

/** Write the applicable rules and linked snapshots to the run's rules index. */
export async function stageRuleSources(out: string, input: StageInput): Promise<StageResult> {
  const files: Files = new Map()
  const unreadableInstructions: string[] = []
  const repositoryFailures: string[] = []
  if (input.repo === undefined) repositoryFailures.push('This repository: not staged (no --tree)')
  let repo: { label: string; staged: Staged } | undefined
  let checks: StaticCheck[] = []
  if (input.repo !== undefined) {
    const all = await listAll(input.repo.reader, 'This repository', repositoryFailures)
    const skills = skillPaths(all)
    const required = [...instructionPaths(all, input.changedPaths), ...policyPaths(all)]
    const paths = [...required, ...skills, ...referencePaths(all, skills)]
    checks = detectStaticChecks(all)
    const staged = await copy(files, input.repo.reader, 'repo', paths)
    for (const path of required) {
      if (staged.has(`repo/${path}`)) continue
      if (isInstructionPath(path)) unreadableInstructions.push(path)
      repositoryFailures.push(`This repository: could not read ${path}`)
    }
    repo = { label: input.repo.refLabel, staged: classify(staged) }
  }
  const missing = [...repositoryFailures, ...input.missing]
  clearStagedRules(out)
  const warnings: string[] = []
  const { deps, consumers } = await stageLinks(out, warnings, files, input, missing)
  missing.push(...warnings)
  const index = renderIndex({
    ...(repo === undefined ? {} : { repo }),
    checks,
    changelogs: await stageChangelogs(files, input, missing),
    deps,
    consumers,
    missing,
  })
  files.set('rules/INDEX.md', index)
  const written = [...files.keys()].sort()
  const hash = createHash('sha256')
  for (const path of written) hash.update(`${path}\0${files.get(path)}\0`)
  for (const [path, text] of files) {
    mkdirSync(dirname(join(out, path)), { recursive: true })
    writeFileSync(join(out, path), text)
  }
  return {
    written,
    ...(unreadableInstructions.length && { unreadableInstructions }),
    ...(repositoryFailures.length && { repositoryRulesIncomplete: true }),
    ...(warnings.length && { warnings }),
    digest: hash.digest('hex'),
    related: deps.map((dep) => dep.name),
    consumers: consumers.map((dep) => dep.name),
    checks: checkTools(checks),
    missing,
  }
}
