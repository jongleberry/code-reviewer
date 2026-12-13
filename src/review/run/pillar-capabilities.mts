import { READ_ONLY, type Capabilities } from '../../harness/types.mts'
import { GUARD_PILLAR } from '../guard.mts'
import type { Pillar } from '../pillar-name.mts'

/** The pillars that may look things up in the configured web references. */
export const WEB_PILLARS: readonly Pillar[] = ['correctness', 'security']

/** The history pillar reads git history through the shell, and nothing else. */
const HISTORY_COMMANDS: readonly string[] = ['git log', 'git show']

/**
 * What a pillar run may do, shared by `review` and `bench` so a bench run grants exactly what a
 * real review does. Pillars read files, hand exploration to the explorer, and load installed rule
 * skills; `skills: false` is a control run without them. `shell` adds command prefixes to the
 * pillar's own and is only for `bench --shell`; `review` never passes it.
 */
export function pillarCapabilities(
  pillar: Pillar,
  skills = true,
  domains: readonly string[] = [],
  shell: readonly string[] = [],
): Capabilities {
  // The guard step reads and searches the tree itself; it never loads a rule skill.
  const base = { ...READ_ONLY, explorer: true, skills: skills && pillar !== GUARD_PILLAR, shell }
  if (pillar === 'history')
    return { ...base, shell: [...HISTORY_COMMANDS, ...shell], readOnlyShell: shell.length === 0 }
  // Only the correctness and security pillars look things up on the web.
  return WEB_PILLARS.includes(pillar) ? { ...base, web: domains } : base
}

/** The verifier reads files and may load rule skills, but dispatch nothing. */
export const SKILL_READER: Capabilities = { ...READ_ONLY, skills: true }

/** The evidence run requests the configured read-only commands. */
export function evidenceCapabilities(
  prefixes: readonly string[],
  env: Record<string, string>,
): Capabilities {
  // All sources share a process. Any source environment requires enforced command prefixes.
  return { ...READ_ONLY, shell: prefixes, readOnlyShell: Object.keys(env).length === 0 }
}

export function verifierCapabilities(web: readonly string[]): Capabilities {
  return { ...SKILL_READER, web }
}
