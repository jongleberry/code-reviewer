import { lstatSync, rmSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { isInstructionPath, isPolicyPath, skillInfo } from './collect.mts'
import type { Staged } from './index-render.mts'
import type { RuleReader } from './reader.mts'

/** Staged file path (relative to the output directory) to its text. */
export type Files = Map<string, string>

/** Copies `paths` into `rules/<dest>/`; returns what was staged. */
export async function copy(
  files: Files,
  reader: RuleReader,
  dest: string,
  paths: readonly string[],
): Promise<Map<string, string>> {
  const staged = new Map<string, string>()
  for (const path of paths) {
    const text = await reader.read(path)
    if (text === undefined) continue
    const rel = `${dest}/${path}`
    files.set(`rules/${rel}`, text)
    staged.set(rel, text)
  }
  return staged
}

export function classify(staged: Map<string, string>): Staged {
  const paths = [...staged.keys()]
  const isSkill = (path: string) => path.endsWith('/SKILL.md')
  return {
    policies: paths.filter((path) => isPolicyPath(path)),
    instructions: paths.filter((path) => isInstructionPath(path)),
    skills: paths.filter(isSkill).map((path) => skillInfo(path, staged.get(path) as string)),
    references: paths.filter(
      (path) => !isSkill(path) && !isInstructionPath(path) && !isPolicyPath(path),
    ),
  }
}

export async function listAll(
  reader: RuleReader,
  name: string,
  missing: string[],
): Promise<string[]> {
  try {
    return await reader.list()
  } catch {
    missing.push(`${name}: could not list files at ${reader.label}`)
    return []
  }
}

/** Every top-level name under `rules/` that `stageRuleSources` writes. */
const STAGED_NAMES = ['INDEX.md', 'repo', 'deps', 'consumers', 'linked', 'changelogs']

export function clearStagedRules(out: string) {
  // A reused output directory must hold only this run's rules, not files an earlier base staged.
  // Remove only what the stager owns, as `clearPrepared` does; other files under `rules/` stay.
  // A checkout can hold a symlink at these paths: unlink the link itself, never its target.
  const rules = join(out, 'rules')
  if (lstatSync(rules, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(rules)
  for (const name of STAGED_NAMES) rmSync(join(rules, name), { recursive: true, force: true })
}
