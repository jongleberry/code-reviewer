import type { RuleReader } from './reader.mts'
import type { StageInput } from './stage.mts'

export function reader(files: Record<string, string>, fail = false): RuleReader {
  return {
    label: 'mem',
    list: async () => {
      if (fail) throw new Error('boom')
      return Object.keys(files)
    },
    read: async (path) => files[path],
  }
}

export const skill = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\nbody`

const DIFF = [
  'diff --git a/src/a.test.ts b/src/a.test.ts',
  "+import { y } from '@acme/lib'",
  '',
].join('\n')

export function input(overrides: Partial<StageInput> = {}): StageInput {
  return {
    changedPaths: ['src/a.test.ts'],
    diff: DIFF,
    repo: {
      reader: reader({
        'AGENTS.md': 'root rules',
        'src/CLAUDE.md': 'src rules',
        'docs/AGENTS.md': 'not ancestor',
        '.agents/skills/x/SKILL.md': skill('x', 'Repo   skill'),
        'src/a.test.ts': 'code',
      }),
      refLabel: 'base abc1234',
    },
    related: [
      {
        name: 'lib',
        refLabel: 'default branch origin/main',
        codeHint: 'clone /c/lib',
        stageCode: false,
        reader: reader({
          'package.json': '{"name":"@acme/lib"}',
          'AGENTS.md': 'lib rules',
          'skills/s/SKILL.md': skill('s', 'Lib skill'),
          'src/index.ts': 'export {}',
        }),
      },
      {
        name: 'unused',
        refLabel: 'x',
        codeHint: '',
        stageCode: false,
        reader: reader({ 'package.json': '{"name":"unused"}', 'AGENTS.md': 'no' }),
      },
    ],
    missing: [],
    ...overrides,
  }
}
