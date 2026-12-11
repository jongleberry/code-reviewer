import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { fillRunText, parseRunText, readRunText } from './run-text.mts'
import { SHIPPED_RUN_MD } from './shipped-run-text.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('parseRunText', () => {
  it('reads every entry of the shipped file, without the marker or the blank lines around it', () => {
    const text = parseRunText(SHIPPED_RUN_MD, '_run.md')
    expect(text.entries['excerpts-alongside']).toBe(
      'The excerpts are alongside loading each skill (with the Skill tool, or without one by reading its `Full skill` path), not instead of it.',
    )
    expect(text.entries['excerpts-replace'].startsWith('## Quoted rules replace loading\n\n')).toBe(
      true,
    )
  })

  it('names the file and entry when an entry is missing', () => {
    const without = SHIPPED_RUN_MD.replace('<!-- text: excerpts-alongside -->', '')
    expect(() => parseRunText(without, '/p/_run.md')).toThrow(
      '/p/_run.md: missing entry "excerpts-alongside"',
    )
  })

  it('names an entry the code does not know', () => {
    expect(() => parseRunText(`${SHIPPED_RUN_MD}\n<!-- text: extra -->\nx\n`, 'f')).toThrow(
      'f: unknown entry "extra"',
    )
  })

  it('names a placeholder an entry has lost', () => {
    const lost = SHIPPED_RUN_MD.replace(
      'all in your first turn: {{skills}}.',
      'all in your first turn.',
    )
    expect(() => parseRunText(lost, 'f')).toThrow('f: entry "skill-instruction" has no {{skills}}')
  })
})

describe('parseRunText placeholders', () => {
  it('names a placeholder the code does not fill, before anything runs', () => {
    const extra = SHIPPED_RUN_MD.replace('{{excerpts}}', '{{excerpts}} {{repo}}')
    expect(() => parseRunText(extra, 'f')).toThrow(
      'f: entry "context" has {{repo}}, which the code does not fill',
    )
  })
})

describe('fillRunText', () => {
  it('fills the placeholders the caller gives', () => {
    const text = parseRunText(SHIPPED_RUN_MD, 'f')
    expect(fillRunText(text, 'skill-instruction', { skills: 'a:b, c:d' })).toContain(
      'all in your first turn: a:b, c:d.',
    )
  })

  it('names a placeholder the caller left out', () => {
    const text = parseRunText(SHIPPED_RUN_MD, 'f')
    expect(() => fillRunText(text, 'excerpts-replace')).toThrow(
      'f: entry "excerpts-replace" uses {{contextFile}}',
    )
  })
})

describe('readRunText', () => {
  it('reads _run.md from a pillars directory and names it in errors', () => {
    const dir = mkdtempSync(join(tmpdir(), 'run-text-'))
    dirs.push(dir)
    writeFileSync(join(dir, '_run.md'), '# empty\n')
    expect(() => readRunText(dir)).toThrow(`${join(dir, '_run.md')}: missing entry`)
  })
})
