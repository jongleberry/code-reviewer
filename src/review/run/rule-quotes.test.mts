import { describe, expect, it } from 'vitest'

import type { ContextSkill } from '../context/types.mts'
import {
  RULE_QUOTE_SKILL_CAP,
  RULE_QUOTE_TOTAL_CAP,
  quotableParts,
  ruleQuotesBlock,
} from './rule-quotes.mts'

const skill = (name: string): ContextSkill => ({
  name,
  description: 'd',
  file: `/skills/${name}/SKILL.md`,
})

const numbered = (count: number, size: number) =>
  Array.from({ length: count }, (_, i) => `${i + 1}. **Rule ${i + 1}.** ${'x'.repeat(size)}`).join(
    '\n\n',
  )

describe('quotableParts', () => {
  it('keeps each section whole when it is under the cap', () => {
    const body = '# T\n\nIntro.\n\n## A\n\n- one\n\n## B\n\n- two'
    expect(quotableParts(body, 1000)).toEqual(['# T\n\nIntro.', '## A\n\n- one', '## B\n\n- two'])
  })

  it('splits a section over the cap into its numbered rules, verbatim, keeping the text before them', () => {
    const body = `# T\n\nIntro.\n\n${numbered(3, 50)}`
    const parts = quotableParts(body, 100)
    expect(parts).toHaveLength(4)
    expect(parts[0]).toBe('# T\n\nIntro.')
    expect(parts[1]).toMatch(/^1\. \*\*Rule 1\./u)
    expect(parts[3]).toMatch(/^3\. \*\*Rule 3\./u)
  })

  it('does not split on a numbered line inside a code fence', () => {
    const fenced = [
      '1. First',
      '',
      '```sql',
      '2. not a rule',
      '```',
      '',
      '~~~',
      '3. also not',
      '~~~',
    ]
    const parts = quotableParts(`${fenced.join('\n')}\n\n2. Second ${'y'.repeat(40)}`, 40)
    expect(parts).toHaveLength(2)
    expect(parts[0]).toContain('2. not a rule')
    expect(parts[0]).toContain('3. also not')
    expect(parts[1]).toMatch(/^2\. Second/u)
  })

  it('closes a fence only on the same marker', () => {
    const body = ['1. A', '```', '~~~', '2. still inside', '```', '2. B'].join('\n')
    expect(quotableParts(`${body}\n${'z'.repeat(60)}`, 30)).toHaveLength(2)
  })
})

describe('ruleQuotesBlock', () => {
  const files: Record<string, string> = {
    '/skills/p:short/SKILL.md': '---\nname: short\n---\n\n# Short\n\n- MUST NOT do X.',
    '/skills/p:long/SKILL.md': `# Long\n\nIntro.\n\n${numbered(12, 600)}`,
    '/skills/p:other/SKILL.md': '# Other\n\n- MUST NOT do Y.',
    '/skills/p:empty/SKILL.md': '---\nname: empty\n---\n',
  }
  const read = (path: string) => {
    const text = files[path]
    if (text === undefined) throw new Error('unreadable')
    return text
  }

  it('is empty when nothing is selected or nothing can be read or quoted', () => {
    expect(ruleQuotesBlock({ pillarText: '', skills: [], readFile: read })).toEqual([])
    expect(
      ruleQuotesBlock({
        pillarText: '',
        skills: [skill('p:gone'), skill('p:empty')],
        readFile: read,
      }),
    ).toEqual([])
  })

  it('quotes a skill verbatim with its path, without its frontmatter', () => {
    const [block] = ruleQuotesBlock({ pillarText: '', skills: [skill('p:short')], readFile: read })
    expect(block).toContain('## Rules that apply to this change')
    expect(block).toContain(
      '### p:short\nFull skill: /skills/p:short/SKILL.md\n> # Short\n>\n> - MUST NOT do X.',
    )
    expect(block).not.toContain('name: short')
    expect(block).not.toContain('more parts not quoted')
  })

  it('quotes a skill the pillar text names first, then the rest in selection order', () => {
    const [block] = ruleQuotesBlock({
      pillarText: 'load p:other for this',
      skills: [skill('p:short'), skill('p:other')],
      readFile: read,
    })
    expect(block!.indexOf('### p:other')).toBeLessThan(block!.indexOf('### p:short'))
  })

  it('caps one skill at whole parts and says how many it left out', () => {
    const [block] = ruleQuotesBlock({ pillarText: '', skills: [skill('p:long')], readFile: read })
    const quoted = block!
      .split('\n')
      .filter((line) => line.startsWith('> '))
      .join('\n')
    expect(quoted.length).toBeLessThanOrEqual(RULE_QUOTE_SKILL_CAP * 1.1)
    expect(quoted).toContain('> 1. **Rule 1.**')
    expect(quoted).not.toContain('Rule 12.')
    expect(block).toMatch(/\d+ more parts not quoted \(over the cap\)\. Read the full skill\./u)
  })

  it('stops at the total cap across skills', () => {
    const skills = ['a', 'b', 'c', 'd'].map((name) => skill(`p:long${name}`))
    for (const { file } of skills) files[file] = files['/skills/p:long/SKILL.md'] as string
    const [block] = ruleQuotesBlock({ pillarText: '', skills, readFile: read })
    const quoted = block!
      .split('\n')
      .filter((line) => line.startsWith('> '))
      .join('\n')
    expect(quoted.length).toBeLessThanOrEqual(RULE_QUOTE_TOTAL_CAP * 1.1)
    expect(block).not.toContain('### p:longd')
  })
})
