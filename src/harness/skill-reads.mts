import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { HarnessRun } from './types.mts'

/** Enough of a skill's start, its frontmatter, to tell that a command printed it. */
const SKILL_START = 256
const LINE_NUMBER = /^ *\d+\t/gmu

/** The staged rule skill at `path`, resolved from the step's directory; undefined for another file. */
export function skillAt(
  path: string,
  { stagedSkills, cwd }: Pick<HarnessRun, 'stagedSkills' | 'cwd'>,
): string | undefined {
  return stagedSkills?.get(resolve(cwd ?? process.cwd(), path))
}

function skillStart(path: string): string {
  try {
    return readFileSync(path, 'utf8').slice(0, SKILL_START).trimEnd()
  } catch {
    return ''
  }
}

/**
 * The staged rule skills whose start one of `outputs` holds. Codex and agy open a skill through a
 * shell, so what a command printed is the trace of the load.
 */
export function skillsPrinted(
  outputs: readonly string[],
  stagedSkills: HarnessRun['stagedSkills'],
): string[] {
  const printed = outputs.map((output) => output.replace(LINE_NUMBER, ''))
  return [...(stagedSkills ?? [])].flatMap(([path, name]) => {
    const start = skillStart(path)
    return start !== '' && printed.some((output) => output.includes(start)) ? [name] : []
  })
}
