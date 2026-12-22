import { skillAt } from './skill-reads.mts'
import type { HarnessRun } from './types.mts'

export type Part = {
  type?: unknown
  name?: unknown
  id?: unknown
  input?: {
    run_in_background?: unknown
    skill?: unknown
    file_path?: unknown
    pattern?: unknown
    path?: unknown
    glob?: unknown
  }
  tool_use_id?: unknown
  is_error?: unknown
}

export type Use = { kind: 'skills' | 'searches'; value: string }
export type Staged = Pick<HarnessRun, 'stagedSkills' | 'cwd'>

function searchLabel(input: NonNullable<Part['input']>): string | undefined {
  const { pattern, path, glob } = input
  if (typeof pattern !== 'string') return undefined
  const where = [
    typeof path === 'string' ? `in ${path}` : '',
    typeof glob === 'string' ? `glob ${glob}` : '',
  ]
  return [pattern, ...where.filter(Boolean)].join(' ')
}

/** What one `tool_use` part records: a skill load or a search; undefined for any other call. */
export function toolUseOf(part: Part, staged: Staged): Use | undefined {
  const input = part.input ?? {}
  // A read of a staged rule skill loads it, as a `Skill` call does.
  const value =
    part.name === 'Skill'
      ? input.skill
      : part.name === 'Read'
        ? skillAt(String(input.file_path), staged)
        : searchLabel(input)
  if (typeof value !== 'string') return undefined
  if (part.name === 'Skill' || part.name === 'Read') return { kind: 'skills', value }
  return part.name === 'Grep' || part.name === 'Glob' ? { kind: 'searches', value } : undefined
}
