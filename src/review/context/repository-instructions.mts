import { instructionCandidates } from '../rules/collect.mts'
import { SKILL_QUOTE_CAP } from './rule-excerpts.mts'
import { splitSections } from './skill-text.mts'
import type { ContextSection, SectionBuilder } from './types.mts'

/** Characters quoted from all the instruction files together; nearest directory first. */
export const INSTRUCTIONS_QUOTE_CAP = 16_000

const SEPARATOR = '\n\n'

const quote = (text: string): string =>
  text
    .split('\n')
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n')

const depth = (path: string): number => path.split('/').length

/**
 * One file's whole sections that fit under `room` and the per-file cap, in order. The first
 * section that does not fit, and every one after it, is named instead.
 */
function quoted(text: string, room: number): { kept: string[]; dropped: string[] } {
  const kept: string[] = []
  const dropped: string[] = []
  let used = 0
  for (const section of splitSections(text)) {
    const cost = section.text.length + (kept.length === 0 ? 0 : SEPARATOR.length)
    if (dropped.length === 0 && used + cost <= Math.min(room, SKILL_QUOTE_CAP)) {
      kept.push(section.text)
      used += cost
    } else dropped.push(section.heading)
  }
  return { kept, dropped }
}

/**
 * This repository's AGENTS.md, CLAUDE.md and REVIEW.md files that cover a changed path (the root and every
 * ancestor directory), quoted verbatim by section, nearest directory first. They are the staged
 * base-ref copies under `rules/repo/`, so the pull request cannot edit what the model is told.
 */
export const repositoryInstructions: SectionBuilder = {
  name: 'repository-instructions',
  async build(input, deps): Promise<ContextSection | null> {
    const names = await deps.exec(
      'git',
      [
        '-C',
        input.tree,
        'diff',
        '--name-only',
        '--no-renames',
        `${input.baseSha}...${input.headSha}`,
      ],
      { timeoutMs: 30_000 },
    )
    const changed = names.split('\n').filter((line) => line !== '')
    const candidates = instructionCandidates(changed).sort(
      (a, b) => depth(b) - depth(a) || a.localeCompare(b),
    )
    const parts: string[] = []
    let room = INSTRUCTIONS_QUOTE_CAP
    for (const path of candidates) {
      const file = `${input.out}/rules/repo/${path}`
      const text = await deps.readFile(file).catch(() => null)
      if (text === null) continue
      const { kept, dropped } = quoted(text, room)
      if (kept.length === 0 && dropped.length === 0) continue
      const lines = [`### ${path}`, `Full file: ${file}`]
      if (kept.length > 0) {
        room -= kept.join(SEPARATOR).length
        lines.push('', quote(kept.join(SEPARATOR)))
      }
      if (dropped.length > 0) {
        lines.push(
          '',
          `Sections not quoted (over the cap): ${dropped.join('; ')}. Read the full file.`,
        )
      }
      parts.push(lines.join('\n'))
    }
    if (parts.length === 0) return null
    return {
      title: 'Repository instructions',
      body: parts.join('\n\n'),
      fullText: `The full instruction files are under ${input.out}/rules/repo/.`,
    }
  },
}
