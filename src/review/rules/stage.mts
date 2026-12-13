import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { instructionPaths, policyPaths, referencePaths, skillPaths } from './collect.mts'
import { NO_CONFIGS, type RepoConfigs } from './config.mts'
import { declaredLinks } from './declared.mts'
import { renderIndex, type Staged } from './index-render.mts'
import { stageClone, type Clone } from './linked-code.mts'
import type { RuleReader } from './reader.mts'
import { findRelated, type Related } from './related.mts'
import { classify, clearStagedRules, copy, listAll, type Files } from './stage-files.mts'
import { checkTools, detectStaticChecks, type StaticCheck } from './static-checks.mts'

export type StageInput = {
  changedPaths: readonly string[]
  diff: string
  readHead?: RuleReader['read']
  repo?: { reader: RuleReader; refLabel: string }
  /** The reviewed repository's `owner/name`, when known. */
  repoId?: string
  /** The reviewer's per-repository configs; none when omitted. */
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

/** What `prepare` reports of the staged rules: the linked repositories, the checks and what is missing. */
export type RuleSummary = Pick<
  StageResult,
  'related' | 'consumers' | 'checks' | 'missing' | 'warnings' | 'repositoryRulesIncomplete'
>

export const ruleSummary = (stage: StageResult): RuleSummary => ({
  related: stage.related,
  ...(stage.repositoryRulesIncomplete && { repositoryRulesIncomplete: true }),
  consumers: stage.consumers,
  checks: stage.checks,
  missing: stage.missing,
  ...(stage.warnings && { warnings: stage.warnings }),
})

type Dep = { name: string; heading: string; label: string; code: string; staged: Staged }
type Item = StageInput['related'][number]

function heading(hit: Related): string {
  const packages = hit.packages.map((name) => `\`${name}\``).join(', ')
  const used = packages === '' ? 'used' : `package ${packages} used`
  return `${hit.name}: ${used} in ${hit.where}`
}

/** Stages one linked repository's instructions and skills under `rules/<kind>/<name>/`. */
async function stageLinked(
  files: Files,
  item: Item,
  kind: 'deps' | 'consumers',
  title: string,
  missing: string[],
): Promise<Dep> {
  const all = await listAll(item.reader, item.name, missing)
  const dest = `${kind}/${item.name}`
  const skills = skillPaths(all)
  const own = [
    ...instructionPaths(all, []),
    ...policyPaths(all),
    ...skills,
    ...referencePaths(all, skills),
  ]
  const staged = classify(await copy(files, item.reader, dest, own))
  // Benchmark fixtures carry the repository's code beside its rules.
  if (item.stageCode) await copy(files, item.reader, dest, all)
  const code = item.stageCode ? `${dest}/` : item.codeHint
  return { name: item.name, heading: title, label: item.refLabel, code, staged }
}

/** Configured dependencies first, then packages the diff imports or bumps, then configured consumers. */
async function stageLinks(
  out: string,
  warnings: string[],
  files: Files,
  input: StageInput,
  missing: string[],
): Promise<{ deps: Dep[]; consumers: Dep[] }> {
  const links = declaredLinks({
    ...(input.repoId === undefined ? {} : { repoId: input.repoId }),
    configs: input.configs ?? NO_CONFIGS,
    candidates: input.related,
    changedPaths: input.changedPaths,
    diff: input.diff,
  })
  missing.push(...links.missing)
  const configured = new Set(links.deps.map((link) => link.name))
  const hits = await findRelated(input.related, input.diff, {
    configured,
    readHead: input.readHead,
  })
  const selected = new Map<string, Item>()
  const find = async (name: string, consumer = false) => {
    const cached = selected.get(name)
    const { pin, notes } = hits.find((hit) => hit.name === name) ?? {}
    if (cached && !pin) return cached
    const item = input.related.find((candidate) => candidate.name === name) as Item
    if (!consumer && notes) warnings.push(...notes)
    if (!item.clone) return item
    const tree = cached ? 'consumer-tree' : 'tree'
    const release = consumer ? undefined : pin
    const snapshot = await stageClone(out, name, item.clone, warnings, release, tree)
    const source = { ...item, ...snapshot }
    selected.set(name, source)
    return source
  }
  const deps: Dep[] = []
  for (const link of links.deps) {
    deps.push(await stageLinked(files, await find(link.name), 'deps', link.heading, missing))
  }
  for (const hit of hits) {
    if (configured.has(hit.name)) continue
    deps.push(await stageLinked(files, await find(hit.name), 'deps', heading(hit), missing))
  }
  const consumers: Dep[] = []
  for (const link of links.consumers) {
    consumers.push(
      await stageLinked(files, await find(link.name, true), 'consumers', link.heading, missing),
    )
  }
  return { deps, consumers }
}

/** Write the applicable rules and linked snapshots to the run's rules index. */
export async function stageRuleSources(out: string, input: StageInput): Promise<StageResult> {
  const files: Files = new Map()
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
      if (!staged.has(`repo/${path}`))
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
    ...(repositoryFailures.length && { repositoryRulesIncomplete: true }),
    ...(warnings.length && { warnings }),
    digest: hash.digest('hex'),
    related: deps.map((dep) => dep.name),
    consumers: consumers.map((dep) => dep.name),
    checks: checkTools(checks),
    missing,
  }
}
