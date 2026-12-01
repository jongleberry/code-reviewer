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

describe('backups and look-alikes', () => {
  it.each([
    'sgconfig.yml.bak',
    'eslint.config.mjs.bak',
    '.eslintrc.json~',
    '.oxlintrc.json.orig',
    'biome.json.old',
    'oxlint.json5',
    'my-sgconfig.yml',
    'prettier.config.js.bak',
    '.flake8.bak',
    'lefthook.yml.bak',
  ])('does not detect %s', (name) => {
    expect(checkTool(name)).toBeUndefined()
    expect(detectStaticChecks([name])).toEqual([])
  })

  it.each([
    ['sgconfig.yml', 'ast-grep'],
    ['sgconfig.yaml', 'ast-grep'],
    ['.oxlintrc.json', 'oxlint'],
    ['.oxlintrc.jsonc', 'oxlint'],
    ['eslint.config.js', 'ESLint'],
    ['eslint.config.cts', 'ESLint'],
    ['.eslintrc', 'ESLint'],
    ['.eslintrc.yml', 'ESLint'],
    ['biome.json', 'Biome'],
    ['.prettierrc', 'Prettier'],
    ['.prettierrc.toml', 'Prettier'],
    ['.jscpd.json', 'jscpd'],
    ['clippy.toml', 'Clippy'],
    ['.rustfmt.toml', 'rustfmt'],
    ['ruff.toml', 'Ruff'],
    ['.flake8', 'Flake8'],
    ['.golangci.yml', 'golangci-lint'],
    ['cspell.json', 'cspell'],
    ['.cspell.config.yaml', 'cspell'],
    ['.pre-commit-config.yaml', 'pre-commit'],
    ['.lefthook-local.yml', 'lefthook'],
  ])('still detects %s as %s', (name, tool) => {
    expect(checkTool(name)).toBe(tool)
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
