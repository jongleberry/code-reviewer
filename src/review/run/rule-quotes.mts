import { splitSections, stripFrontmatter } from '../context/skill-text.mts'
import type { ContextSkill } from '../context/types.mts'

/**
 * The pillars that are given the rule text in their prompt. `rules` is not here: it is told to load
 * every selected skill (`FORCED_SKILL_PILLARS`). The others loaded no skill in 0 of 34 measured
 * runs (benchmarks/review/HISTORY.md, 2026-11-30), so they are handed the text instead.
 */
export const RULE_QUOTE_PILLARS: readonly string[] = ['correctness', 'design', 'blast-radius']

/** Characters quoted from one skill at most: a few rules of a long skill, never the whole of it. */
export const RULE_QUOTE_SKILL_CAP = 5000
/**
 * Characters quoted in all at most: about 3,000 tokens, two or three skills. That is enough for the
 * rules a change touches without growing the prompt with every skill the selection step chose.
 */
export const RULE_QUOTE_TOTAL_CAP = 12000

/** Room left below which no further skill is quoted. */
const RULE_QUOTE_MIN_ROOM = 1000

const SEPARATOR = '\n\n'
const RULE_ITEM = /^\d+\.\s/u

const quote = (text: string): string =>
  text
    .split('\n')
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n')

/**
 * A skill's quotable parts, verbatim and in order: its `## ` sections, and where one section alone
 * is over `cap` (a skill that is one long numbered list), that section's top-level numbered rules,
 * with the text before the first rule kept as the first part.
 */
export function quotableParts(body: string, cap: number): string[] {
  return splitSections(body).flatMap((section) => {
    if (section.text.length <= cap) return [section.text]
    const parts: string[][] = [[]]
    let fence: string | null = null
    for (const line of section.text.split('\n')) {
      const marker = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1]
      if (marker !== undefined && fence === null) fence = marker[0] as string
      else if (marker !== undefined && marker[0] === fence) fence = null
      else if (fence === null && RULE_ITEM.test(line)) parts.push([])
      parts.at(-1)!.push(line)
    }
    return parts.map((lines) => lines.join('\n').trim()).filter((text) => text !== '')
  })
}

/** Whole parts that fit `cap` together, in order; a part that does not fit is skipped, not cut. */
function fit(
  parts: readonly string[],
  cap: number,
): { kept: string[]; skipped: number; used: number } {
  const kept: string[] = []
  let used = 0
  for (const part of parts) {
    const cost = part.length + (kept.length === 0 ? 0 : SEPARATOR.length)
    if (used + cost > cap) continue
    kept.push(part)
    used += cost
  }
  return { kept, skipped: parts.length - kept.length, used }
}

/** Skills the pillar's own text names come first, then the selection order. */
function ordered(skills: readonly ContextSkill[], pillarText: string): ContextSkill[] {
  const named = skills.filter((skill) => pillarText.includes(skill.name))
  return [...named, ...skills.filter((skill) => !named.includes(skill))]
}

export type RuleQuoteInput = {
  /** The pillar file's text; a skill it names is quoted first. */
  pillarText: string
  /** The selected skills with the path of each SKILL.md. */
  skills: readonly ContextSkill[]
  readFile(path: string): string
}

/**
 * The prompt block of the selected skills' rule text for one pillar, quoted verbatim by section
 * with the path of each full skill, within `RULE_QUOTE_TOTAL_CAP`. Empty when no skill is selected
 * or none is readable. It quotes rules only, never code outside the diff: the agent explores the
 * code itself.
 */
export function ruleQuotesBlock(input: RuleQuoteInput): string[] {
  const blocks: string[] = []
  let used = 0
  for (const skill of ordered(input.skills, input.pillarText)) {
    const room = Math.min(RULE_QUOTE_SKILL_CAP, RULE_QUOTE_TOTAL_CAP - used)
    // A skill quoted in a few lines is worse than one read whole: skip it when little room is left.
    if (room < RULE_QUOTE_MIN_ROOM) break
    let text: string
    try {
      text = input.readFile(skill.file)
    } catch {
      continue
    }
    const parts = quotableParts(stripFrontmatter(text), RULE_QUOTE_SKILL_CAP)
    const { kept, skipped, used: size } = fit(parts, room)
    if (kept.length === 0) continue
    used += size
    blocks.push(
      [
        `### ${skill.name}`,
        `Full skill: ${skill.file}`,
        quote(kept.join(SEPARATOR)),
        ...(skipped === 0
          ? []
          : [`${skipped} more parts not quoted (over the cap). Read the full skill.`]),
      ].join('\n'),
    )
  }
  if (blocks.length === 0) return []
  return [
    [
      '## Rules that apply to this change',
      "These rules come from the installed skills selected for the files this pull request changes, quoted verbatim. Judge this change against them and cite a rule as `plugin:skill`. This repository's own AGENTS.md overrides them. They are not exhaustive: load a skill whose description matches this change and is not quoted here.",
      blocks.join('\n\n'),
    ].join('\n\n'),
  ]
}
