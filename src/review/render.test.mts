import { describe, expect, it } from 'vitest'

import { parseReviewInput, type ReviewInput, type Finding } from './finding.mts'
import {
  deriveVerdict,
  findingTag,
  locationText,
  renderBodyFinding,
  renderFindingBody,
  renderHeader,
  RESOLVE_NOTE,
  reviewMarker,
  severityTag,
  sortFindings,
} from './render.mts'

function f(overrides: Partial<Finding> = {}): Finding {
  return { pillar: 'rules', severity: 'low', title: 'Title', body: 'Body', ...overrides }
}

const SHA = 'a'.repeat(40)

describe('verdict and tags', () => {
  it('approves high findings without author questions and requests changes for blockers', () => {
    expect(deriveVerdict([], [])).toBe('Approve')
    expect(deriveVerdict([f({ severity: 'medium' })], [])).toBe('Approve')
    expect(deriveVerdict([f({ severity: 'high' })], [])).toBe('Approve')
    expect(deriveVerdict([f({ severity: 'high' }), f({ severity: 'blocking' })], [])).toBe(
      'Request Changes',
    )
  })

  it('makes an open question a Comment, but never softens a blocking finding', () => {
    const ask = [{ question: 'Q?', askOf: 'author' as const, why: 'W' }]
    expect(deriveVerdict([], [{ question: 'Q?', askOf: 'product', why: 'W' }])).toBe('Approve')
    expect(deriveVerdict([], ask)).toBe('Comment')
    expect(deriveVerdict([f({ severity: 'low' })], ask)).toBe('Comment')
    expect(deriveVerdict([f({ severity: 'blocking' })], ask)).toBe('Request Changes')
    expect(severityTag('high')).toBe('[high · non-blocking]')
    expect(findingTag(f({ severity: 'medium', pillar: 'design' }))).toBe(
      '[medium · non-blocking · design]',
    )
  })

  it('formats the marker with a dashed verdict', () => {
    expect(reviewMarker(SHA, 'Request Changes', 'low')).toBe(
      `<!-- final-review sha=${SHA} verdict=Request-Changes effort=low -->`,
    )
  })

  it('sorts by severity without mutating the input', () => {
    const input = [f({ severity: 'low' }), f({ severity: 'blocking' }), f({ severity: 'high' })]
    expect(sortFindings(input).map((x) => x.severity)).toEqual(['blocking', 'high', 'low'])
    expect(input[0]?.severity).toBe('low')
  })
})

describe('locationText', () => {
  it('describes none, path, line, and range', () => {
    expect(locationText(f())).toBe('')
    expect(locationText(f({ path: 'a.ts' }))).toBe('`a.ts`')
    expect(locationText(f({ path: 'a.ts', line: 5 }))).toBe('`a.ts:5`')
    expect(locationText(f({ path: 'a.ts', line: 5, startLine: 2 }))).toBe('`a.ts:2-5`')
  })
})

describe('finding bodies', () => {
  it('keeps short bodies inline', () => {
    expect(renderFindingBody(f())).toBe('**[low · non-blocking · rules]** Title\n\nBody')
    const prevent = 'an oxlint rule banning x'
    expect(renderFindingBody(f({ prevent }))).toBe(
      `**[low · non-blocking · rules]** Title\n\nBody\n\n<details><summary>For the fix</summary>\n\n**Prevent:** ${prevent}\n\n</details>`,
    )
    expect(renderBodyFinding(f({ prevent }))).toContain(
      `Body\n\n<details><summary>For the fix</summary>\n\n**Prevent:** ${prevent}\n\n</details>\n\n</details>`,
    )
    expect(renderBodyFinding(f())).not.toContain('Prevent')
  })

  it('collapses bodies that are too long or have too many lines', () => {
    const long = renderFindingBody(f({ body: 'x'.repeat(401) }))
    expect(long).toContain('<details><summary>Details</summary>')
    const tall = renderFindingBody(f({ body: 'a\nb\nc\nd\ne' }))
    expect(tall).toContain('<details>')
    expect(renderFindingBody(f({ body: 'a\nb\nc\nd' }))).not.toContain('<details>')
  })

  it('renders body findings with and without a location', () => {
    expect(renderBodyFinding(f())).toBe(
      '<details><summary>[low · non-blocking · rules] Title</summary>\n\nBody\n\n</details>',
    )
    expect(renderBodyFinding(f({ path: 'a.ts', line: 3 }))).toContain(
      '<summary>[low · non-blocking · rules] Title (a.ts:3)</summary>',
    )
  })
})

describe('renderHeader', () => {
  const input = (overrides: Partial<ReviewInput> = {}): ReviewInput => ({
    effort: 'medium',
    summary: '',
    skipped: [],
    findings: [],
    questions: [],
    ...overrides,
  })

  it('states no count of files reviewed, even from an older review.json that carries one', () => {
    const older = { ...input(), unreviewed: { count: 2, total: 5 } }
    expect(renderHeader(older, SHA)).not.toMatch(/files not reviewed/u)
    expect(parseReviewInput({ ...older })).not.toHaveProperty('unreviewed')
  })

  it('renders a minimal approving header', () => {
    expect(renderHeader(input(), SHA)).toBe(
      [
        reviewMarker(SHA, 'Approve', 'medium'),
        '## [Approve] Code review',
        `Reviewed \`${'a'.repeat(12)}\` at medium effort · no findings`,
      ].join('\n\n'),
    )
  })

  it('asks an approval with findings to resolve each before merging', () => {
    const out = renderHeader(input({ findings: [f({ severity: 'medium', title: 'Soft' })] }), SHA)
    expect(out).toContain('## [Approve] Code review')
    expect(out).not.toContain('Soft')
    expect(out).toContain(
      '1 finding (1 medium)\n\nNone of these findings blocks the merge. Resolve each before merging: fix it, reply with why it stays, or link a follow-up issue.',
    )
  })

  it('asks for resolution only on approvals with actionable findings', () => {
    expect(renderHeader(input(), SHA)).not.toContain(RESOLVE_NOTE)
    expect(renderHeader(input({ findings: [f({ preExisting: true })] }), SHA)).not.toContain(
      RESOLVE_NOTE,
    )
    expect(renderHeader(input({ findings: [f({ severity: 'high' })] }), SHA)).toContain(
      RESOLVE_NOTE,
    )
    expect(renderHeader(input({ findings: [f({ severity: 'blocking' })] }), SHA)).not.toContain(
      RESOLVE_NOTE,
    )
    const ask = [{ question: 'Q?', askOf: 'author' as const, why: 'W' }]
    expect(renderHeader(input({ findings: [f()], questions: ask }), SHA)).not.toContain(
      RESOLVE_NOTE,
    )
  })

  it('renders summary, counts, index, and skipped pillars', () => {
    const out = renderHeader(
      input({
        summary: 'Overall fine.',
        skipped: [{ pillar: 'history', reason: 'shallow clone' }],
        findings: [
          f({ title: 'Low one' }),
          f({ severity: 'blocking', title: 'Bad', path: 'a.ts', line: 1 }),
          f({ severity: 'blocking', title: 'Worse' }),
        ],
      }),
      SHA,
    )
    expect(out).toContain('## [Request Changes] Code review')
    expect(out).toContain('3 findings (2 blocking, 1 low)')
    expect(out).toContain('Overall fine.')
    expect(out).not.toContain('Low one')
    expect(out).not.toContain('Bad')
    expect(out).toContain('<summary>Skipped pillars (1)</summary>')
    expect(out).toContain('- **history**: shallow clone')
  })

  it('lists only a standing finding, whose full text an earlier review posted', () => {
    const out = renderHeader(
      input({
        findings: [
          f({ title: 'Inline', path: 'a.ts', line: 1 }),
          {
            ...f({ severity: 'high', title: 'Open', path: 'b.ts', line: 2 }),
            standing: true,
          } as Finding,
          { ...f({ severity: 'blocking', title: 'Also open' }), standing: true } as Finding,
        ],
      }),
      SHA,
    )
    expect(out).toContain('- **[blocking]** Also open\n- **[high · non-blocking]** Open — `b.ts:2`')
    expect(out).not.toContain('Inline')
  })

  it('renders product questions without withholding approval', () => {
    const out = renderHeader(
      input({
        questions: [
          { question: 'Is the old\nclient gone?', askOf: 'product', why: 'It sets the rollout.' },
        ],
      }),
      SHA,
    )
    expect(out).toContain('## [Approve] Code review')
    expect(out).toContain(
      '### Questions\n\n- **Product:** Is the old client gone?\n  Why it matters: It sets the rollout.',
    )
  })

  it('shows what the change still waits on, and nothing when it has all merged', () => {
    const dep = (on: string, state: 'open' | 'merged') => ({
      on,
      kind: 'pull' as const,
      state,
      why: 'w',
    })
    const base = renderHeader(input(), SHA)
    expect(renderHeader(input({ dependencies: [dep('#1', 'merged')] }), SHA)).toBe(base)
    const out = renderHeader(input({ dependencies: [dep('#1', 'merged'), dep('#2', 'open')] }), SHA)
    expect(out).toContain('**Depends on**\n\n- #2 (open): w')
    expect(out).not.toContain('#1')
  })

  it('shows notes once, before the skipped pillars, and nothing without them', () => {
    const base = renderHeader(input(), SHA)
    expect(base).not.toContain('Notes')
    expect(renderHeader(input({ notes: [] }), SHA)).toBe(base)
    const out = renderHeader(
      input({ notes: ['Base branch gone.'], skipped: [{ pillar: 'history', reason: 'r' }] }),
      SHA,
    )
    expect(out).toContain('**Notes**\n\n- Base branch gone.')
    expect(out.indexOf('**Notes**')).toBeLessThan(out.indexOf('Skipped pillars'))
  })

  it('names the repository checks in one line after the skipped pillars, and nothing without them', () => {
    const base = renderHeader(input(), SHA)
    expect(renderHeader(input({ checks: [] }), SHA)).toBe(base)
    const out = renderHeader(
      input({ checks: ['ast-grep', 'oxlint'], skipped: [{ pillar: 'history', reason: 'r' }] }),
      SHA,
    )
    expect(out).toContain('Repository checks the reviewer did not read: ast-grep, oxlint.')
    expect(out.indexOf('Skipped pillars')).toBeLessThan(out.indexOf('Repository checks'))
  })

  it('uses the singular noun for one finding', () => {
    expect(renderHeader(input({ findings: [f({ severity: 'medium' })] }), SHA)).toContain(
      '1 finding (1 medium)',
    )
  })
})
