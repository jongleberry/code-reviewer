import { describe, expect, it } from 'vitest'

import { repositoryChecks } from './repository-checks.mts'
import type { ContextDeps, ContextInput } from './types.mts'

const input: ContextInput = {
  repo: 'o/r',
  pr: 1,
  tree: '/tree',
  baseSha: 'base',
  headSha: 'head',
  out: '/out',
  skills: [],
}

function deps(root: string[], workflows: string[]): ContextDeps {
  return {
    exec: async (_command, args) => {
      expect(args).toContain('base')
      return (args.includes('.github/workflows/') ? workflows : root).join('\n')
    },
    readFile: async () => {
      throw new Error('ENOENT')
    },
  }
}

describe('repositoryChecks', () => {
  it('names the check configuration files at the base ref, not other files', async () => {
    const section = await repositoryChecks.build(
      input,
      deps(
        ['.no-mistakes.yml', '.oxlintrc.json', 'sgconfig.yml', 'AGENTS.md', 'README.md', 'src'],
        ['.github/workflows/ci.yml'],
      ),
    )
    expect(section!.title).toBe('Repository checks')
    expect(section!.body).toContain('- `.no-mistakes.yml`')
    expect(section!.body).toContain('- `.oxlintrc.json`')
    expect(section!.body).toContain('- `sgconfig.yml`')
    expect(section!.body).toContain('- `.github/workflows/ci.yml`')
    expect(section!.body).not.toContain('AGENTS.md')
    expect(section!.body).not.toContain('README')
  })

  it('has nothing to say when the repository configures no check', async () => {
    expect(await repositoryChecks.build(input, deps(['README.md'], []))).toBeNull()
  })

  it('treats a failed listing as nothing found', async () => {
    const failing: ContextDeps = {
      exec: async () => {
        throw new Error('bad ref')
      },
      readFile: async () => '',
    }
    expect(await repositoryChecks.build(input, failing)).toBeNull()
  })
})
