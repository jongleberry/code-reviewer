import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const REFERENCES = join(import.meta.dirname, '..', '..', '..', 'skills', 'review', 'references')

function words(path: string): string {
  return readFileSync(join(REFERENCES, path), 'utf8').replace(/\s+/g, ' ')
}

describe('refute.md CI rules', () => {
  it.each([
    'Reject a finding whose defect a check this repository runs in CI detects (a formatter, linter, type checker, AST or static rule, or another CI check; reason: CI reports it).',
    "Keep a finding about what a check's actual result means for the change, such as a failing check that shows an acceptance criterion is not met.",
    "Confirm a claim that a CI check fails or will fail only from that check's actual result at the reviewed head, never by inferring it from reading code; if there is no result yet, drop the claim.",
  ])('quotes verifier.md step 2 verbatim: %s', (rule) => {
    expect(words('refute.md')).toContain(rule)
    expect(words('verifier.md')).toContain(rule)
  })
})
