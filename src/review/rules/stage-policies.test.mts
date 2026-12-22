import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { dirReader } from './reader.mts'
import { stageRuleSources } from './stage.mts'

const FIXTURES = join(import.meta.dirname, 'fixtures/policies')

let out: string
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), 'stage-policies-'))
})
afterEach(() => rmSync(out, { recursive: true, force: true }))

describe('stageRuleSources policies', () => {
  it("stages the repository's no-mistakes policy files and lists them", async () => {
    const result = await stageRuleSources(out, {
      changedPaths: ['src/a.test.ts'],
      diff: "diff --git a/src/a.test.ts b/src/a.test.ts\n+import { y } from '@acme/lib'\n",
      repo: { reader: dirReader(join(FIXTURES, 'repo')), refLabel: 'base abc1234' },
      related: [
        {
          name: 'lib',
          refLabel: 'default branch origin/main',
          codeHint: 'clone /c/lib',
          stageCode: false,
          reader: dirReader(join(FIXTURES, 'dep')),
        },
      ],
      missing: [],
    })
    expect(result.written).toEqual([
      'rules/INDEX.md',
      'rules/repo/.no-mistakes/rules/nested/more.yaml',
      'rules/repo/.no-mistakes/rules/policies.yml',
      'rules/repo/AGENTS.md',
    ])
    expect(readFileSync(join(out, 'rules/repo/.no-mistakes/rules/policies.yml'), 'utf8')).toContain(
      'exact: expect.poll',
    )
    const index = readFileSync(join(out, 'rules/INDEX.md'), 'utf8')
    expect(index).toContain(
      [
        'Instructions:',
        '- repo/AGENTS.md',
        'Policies (CI enforces these and reports every break, so they are not rules to review this change against. They show what a suggested fix must not use, and which checks already exist):',
        '- repo/.no-mistakes/rules/ (2 files)',
      ].join('\n'),
    )
    expect(index).not.toContain('more.yaml')
    expect(index).not.toContain('References')
  })
})
