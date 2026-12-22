import { describe, expect, it } from 'vitest'

import { INSTRUCTIONS_QUOTE_CAP, repositoryInstructions } from './repository-instructions.mts'
import { SKILL_QUOTE_CAP } from './rule-excerpts.mts'
import type { ContextDeps, ContextInput } from './types.mts'

const input: ContextInput = {
  repo: 'o/r',
  pr: 1,
  tree: '/tree',
  baseSha: 'b',
  headSha: 'h',
  out: '/out',
  skills: [],
}

const ROOT = '# Root\n\n## Rules\n\n- Root rule.\n'
const PSQL = '# Store\n\n## Prelaunch storage\n\n- Edit migrations in place.\n'

function deps(changed: string[], files: Record<string, string>): ContextDeps {
  return {
    exec: async () => changed.join('\n'),
    readFile: async (path) => {
      const text = files[path]
      if (text === undefined) throw new Error('ENOENT')
      return text
    },
  }
}

describe('repositoryInstructions', () => {
  it('quotes the files of each ancestor directory of a changed path, nearest first', async () => {
    const section = await repositoryInstructions.build(
      input,
      deps(['backend/data-stores/psql/migrations/0450.sql'], {
        '/out/rules/repo/AGENTS.md': ROOT,
        '/out/rules/repo/backend/data-stores/psql/AGENTS.md': PSQL,
        '/out/rules/repo/docs/AGENTS.md': '# Docs\n',
      }),
    )
    expect(section!.title).toBe('Repository instructions')
    expect(section!.fullText).toBe('The full instruction files are under /out/rules/repo/.')
    expect(section!.body).toContain('### backend/data-stores/psql/AGENTS.md')
    expect(section!.body).toContain('Full file: /out/rules/repo/backend/data-stores/psql/AGENTS.md')
    expect(section!.body).toContain('> - Edit migrations in place.')
    expect(section!.body).toContain('> - Root rule.')
    expect(section!.body).not.toContain('Docs')
    expect(section!.body.indexOf('psql/AGENTS.md')).toBeLessThan(
      section!.body.indexOf('### AGENTS.md'),
    )
    expect(section!.body).not.toContain('Sections not quoted')
  })

  it('has nothing to say when no instruction file is staged', async () => {
    expect(await repositoryInstructions.build(input, deps(['a/b.ts'], {}))).toBeNull()
    expect(await repositoryInstructions.build(input, deps([], {}))).toBeNull()
  })

  it('names the sections that do not fit under the cap and quotes whole sections only', async () => {
    const big = `## Small\n\n- ok\n\n## Large\n\n${'x'.repeat(SKILL_QUOTE_CAP)}\n\n## After\n\n- later\n`
    const section = await repositoryInstructions.build(
      input,
      deps(['a.ts'], { '/out/rules/repo/AGENTS.md': big }),
    )
    expect(section!.body).toContain('> - ok')
    expect(section!.body).not.toContain('xxxx')
    expect(section!.body).toContain('Sections not quoted (over the cap): Large; After.')
  })

  it('quotes less from a shallower file once the shared cap is used up', async () => {
    const half = `## A\n\n${'y'.repeat(SKILL_QUOTE_CAP - 20)}\n`
    const files = {
      '/out/rules/repo/AGENTS.md': half,
      '/out/rules/repo/a/AGENTS.md': half,
      '/out/rules/repo/a/b/AGENTS.md': half,
    }
    const section = await repositoryInstructions.build(input, deps(['a/b/c.ts'], files))
    const quoted = section!.body.split('\n').filter((line) => line.startsWith('> y'))
    expect(quoted.length).toBe(2)
    expect(quoted.join('').length).toBeLessThanOrEqual(INSTRUCTIONS_QUOTE_CAP)
    expect(section!.body.match(/Sections not quoted/gu)).toHaveLength(1)
  })
})
