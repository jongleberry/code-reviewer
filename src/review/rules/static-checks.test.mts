import { describe, expect, it } from 'vitest'

import { checkTool, checkTools, detectStaticChecks } from './static-checks.mts'

describe('detectStaticChecks', () => {
  it('finds several tools at the root, by file name, sorted by tool then path', () => {
    expect(
      detectStaticChecks([
        'src/a.ts',
        'sgconfig.yml',
        'eslint.config.mjs',
        '.eslintrc.json',
        '.oxlintrc.json',
        'biome.jsonc',
        'README.md',
      ]),
    ).toEqual([
      { tool: 'ast-grep', path: 'sgconfig.yml' },
      { tool: 'Biome', path: 'biome.jsonc' },
      { tool: 'ESLint', path: '.eslintrc.json' },
      { tool: 'ESLint', path: 'eslint.config.mjs' },
      { tool: 'oxlint', path: '.oxlintrc.json' },
    ])
  })

  it('finds one tool', () => {
    expect(detectStaticChecks(['sgconfig.yaml', 'package.json'])).toEqual([
      { tool: 'ast-grep', path: 'sgconfig.yaml' },
    ])
  })

  it('finds none, and ignores a config that is not at the root', () => {
    expect(detectStaticChecks(['package.json', 'packages/a/sgconfig.yml', 'oxlint.toml'])).toEqual(
      [],
    )
    expect(detectStaticChecks([])).toEqual([])
  })
})

describe('checkTool', () => {
  it.each([
    ['sgconfig.yml', 'ast-grep'],
    ['oxlint.json', 'oxlint'],
    ['.oxfmtrc.json', 'oxfmt'],
    ['prettier.config.js', 'Prettier'],
    ['lefthook.yml', 'lefthook'],
    ['AGENTS.md', undefined],
  ])('%s configures %s', (name, tool) => {
    expect(checkTool(name)).toBe(tool)
  })
})

describe('checkTools', () => {
  it('lists each tool once', () => {
    expect(
      checkTools([
        { tool: 'ESLint', path: '.eslintrc.json' },
        { tool: 'ESLint', path: 'eslint.config.mjs' },
        { tool: 'oxlint', path: '.oxlintrc.json' },
      ]),
    ).toEqual(['ESLint', 'oxlint'])
  })
})
