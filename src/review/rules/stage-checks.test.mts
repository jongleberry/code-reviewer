import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { dirReader } from './reader.mts'
import { stageRuleSources } from './stage.mts'

const FIXTURES = join(import.meta.dirname, 'fixtures/checks')

let out: string
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), 'stage-checks-'))
})
afterEach(() => rmSync(out, { recursive: true, force: true }))

const stage = (name: string) =>
  stageRuleSources(out, {
    changedPaths: ['src/a.ts'],
    diff: '',
    repo: { reader: dirReader(join(FIXTURES, name)), refLabel: 'base abc1234' },
    related: [],
    missing: [],
  })

describe('stageRuleSources static checks', () => {
  it('lists the root static-check configs without staging or reading them', async () => {
    const result = await stage('repo')
    expect(result.checks).toEqual(['ast-grep', 'ESLint', 'oxlint'])
    expect(result.written).toEqual(['rules/INDEX.md', 'rules/repo/AGENTS.md'])
    const index = readFileSync(join(out, 'rules/INDEX.md'), 'utf8')
    expect(index).toContain(
      [
        '## Static checks this repository runs',
        '',
        'The reviewer has not read the rules of these checks and does not report what they catch. Their presence is all it knows; do not take a review as having checked them.',
        '- ast-grep: sgconfig.yml',
        '- ESLint: eslint.config.mjs',
        '- oxlint: .oxlintrc.json',
      ].join('\n'),
    )
    expect(index).not.toContain('src/sgconfig.yml')
  })

  it('omits the section when the repository has no static check, or is not staged', async () => {
    const none = await stage('none')
    expect(none.checks).toEqual([])
    expect(readFileSync(join(out, 'rules/INDEX.md'), 'utf8')).not.toContain('Static checks')
    const unstaged = await stageRuleSources(out, {
      changedPaths: [],
      diff: '',
      related: [],
      missing: [],
    })
    expect(unstaged.checks).toEqual([])
  })
})
