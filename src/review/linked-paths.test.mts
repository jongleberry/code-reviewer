import { describe, expect, it } from 'vitest'

import { renderAnswer } from './answers.mts'
import { parseReviewInput } from './finding.mts'
import { shortenLinkedPaths } from './linked-paths.mts'

const run = '/srv/state/runs/acme/app/1-abc'
const code = `${run}/rules/linked/web/tree/src/a.ts`
const short = 'linked/web/tree/src/a.ts'

describe('shortenLinkedPaths', () => {
  it.each([
    [`${code}:12 calls it`, `${short}:12 calls it`],
    [`see \`${code}\``, `see \`${short}\``],
    [`(${code})`, `(${short})`],
    [`~/state/rules/linked/web/tree/src/a.ts`, short],
    [`GET /api/a and ${code}`, `GET /api/a and ${short}`],
  ])('drops the run directory from %s', (text, expected) => {
    expect(shortenLinkedPaths(text)).toBe(expected)
  })

  it.each([
    'https://example.com/docs/rules/linked/web/tree/a.ts',
    'src/rules/linked/web/tree/a.ts',
    '/etc/rules/linked/list.txt',
  ])('leaves %s alone', (text) => {
    expect(shortenLinkedPaths(text)).toBe(text)
  })

  it('reaches every text of a review that can be posted', () => {
    const review = parseReviewInput({
      summary: code,
      findings: [
        { severity: 'low', pillar: 'correctness', title: code, body: code, fix: code, path: code },
      ],
      questions: [{ askOf: 'author', question: code, why: code }],
      answers: [{ thread: 'PRRT_1', body: code, at: code }],
    })
    expect(JSON.stringify(review)).not.toContain(run)
    expect(review.findings[0]?.body).toBe(short)
    expect(review.answers?.map((answer) => renderAnswer(answer)).join()).not.toContain(run)
  })
})
