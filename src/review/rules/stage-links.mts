import { instructionPaths, policyPaths, referencePaths, skillPaths } from './collect.mts'
import { NO_CONFIGS } from './config.mts'
import { declaredLinks } from './declared.mts'
import type { Staged } from './index-render.mts'
import { stageClone } from './linked-code.mts'
import type { StageInput } from './stage.mts'
import { findRelated, type Related } from './related.mts'
import { classify, copy, listAll, type Files } from './stage-files.mts'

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
export async function stageLinks(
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
    readBase: input.readBase,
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
