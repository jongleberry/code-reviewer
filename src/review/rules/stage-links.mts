import { instructionPaths, policyPaths, referencePaths, skillPaths } from './collect.mts'
import { NO_CONFIGS } from './config.mts'
import { declaredLinks } from './declared.mts'
import type { Staged } from './index-render.mts'
import { stageClone } from './linked-code.mts'
import type { StageInput } from './stage.mts'
import { classify, copy, listAll, type Files } from './stage-files.mts'

type Dep = { name: string; heading: string; label: string; code: string; staged: Staged }
type Item = StageInput['related'][number]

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
  const selected = new Map<string, Item>()
  const find = async (name: string) => {
    const cached = selected.get(name)
    if (cached) return cached
    const item = input.related.find((candidate) => candidate.name === name) as Item
    if (!item.clone) return item
    const source = { ...item, ...(await stageClone(out, name, item.clone, warnings)) }
    selected.set(name, source)
    return source
  }
  const deps: Dep[] = []
  for (const link of links.deps) {
    deps.push(await stageLinked(files, await find(link.name), 'deps', link.heading, missing))
  }
  const consumers: Dep[] = []
  for (const link of links.consumers) {
    consumers.push(
      await stageLinked(files, await find(link.name), 'consumers', link.heading, missing),
    )
  }
  return { deps, consumers }
}
