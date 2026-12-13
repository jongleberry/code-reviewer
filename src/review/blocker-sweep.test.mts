import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it.each(['pillars/_contract.md', 'verifier.md'])(
  '%s puts the blocker sweep and any unchecked scope in the collapsed fix',
  (file) => {
    const url = new URL(`../../skills/review/references/${file}`, import.meta.url)
    const prompt = readFileSync(url, 'utf8').replace(/\s+/gu, ' ')
    expect(prompt).toContain('Keep sibling details out of `body`')
    expect(prompt).toContain('For every `blocking` finding, require `fix`')
    expect(prompt).toContain('In `fix` only, name the class of gap in one line')
    expect(prompt).toContain('list each sibling site you checked in the diff as affected or clear')
    expect(prompt).toContain(
      'If you cannot check them all, ask the author to sweep the class and say where to look',
    )
  },
)
