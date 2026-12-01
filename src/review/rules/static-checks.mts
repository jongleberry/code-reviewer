/** A root file that configures a static check the repository runs. */
export type StaticCheck = { tool: string; path: string }

const SCRIPT = 'js|cjs|mjs|ts|cts|mts'
const DATA = 'json|jsonc|ya?ml'

/** Root file names that configure a tool, matched in full so a backup such as `sgconfig.yml.bak` is not one. Presence is all the reviewer reads. */
const TOOLS: readonly { tool: string; names: RegExp }[] = [
  { tool: 'ast-grep', names: /^sgconfig\.ya?ml$/u },
  { tool: 'oxlint', names: /^(?:\.oxlintrc(?:\.jsonc?)?|oxlint\.json)$/u },
  { tool: 'oxfmt', names: /^\.oxfmtrc(?:\.jsonc?)?$/u },
  {
    tool: 'ESLint',
    names: new RegExp(
      `^(?:\\.eslintrc(?:\\.(?:${SCRIPT}|${DATA}))?|eslint\\.config\\.(?:${SCRIPT}))$`,
      'u',
    ),
  },
  { tool: 'Biome', names: /^biome\.jsonc?$/u },
  {
    tool: 'Prettier',
    names: new RegExp(
      `^(?:\\.prettierrc(?:\\.(?:${SCRIPT}|json5?|ya?ml|toml))?|prettier\\.config\\.(?:${SCRIPT}))$`,
      'u',
    ),
  },
  { tool: 'jscpd', names: /^\.jscpd(?:\.json)?$/u },
  { tool: 'Clippy', names: /^\.?clippy\.toml$/u },
  { tool: 'rustfmt', names: /^\.?rustfmt\.toml$/u },
  { tool: 'Ruff', names: /^\.?ruff\.toml$/u },
  { tool: 'Flake8', names: /^\.flake8$/u },
  { tool: 'golangci-lint', names: /^\.golangci\.(?:ya?ml|toml|json)$/u },
  { tool: 'cspell', names: new RegExp(`^\\.?cspell(?:\\.config)?\\.(?:${DATA}|${SCRIPT})$`, 'u') },
  { tool: 'pre-commit', names: /^\.pre-commit-config\.ya?ml$/u },
  { tool: 'lefthook', names: /^\.?lefthook(?:-local)?\.(?:ya?ml|json|toml)$/u },
]

/** The tool a root file name configures, if any. */
export function checkTool(name: string): string | undefined {
  return TOOLS.find(({ names }) => names.test(name))?.tool
}

/**
 * The static checks a repository configures at its root, found by file name alone: no config is
 * parsed, so the reviewer knows a check exists and not what its rules say.
 */
export function detectStaticChecks(all: readonly string[]): StaticCheck[] {
  return all
    .filter((path) => !path.includes('/'))
    .flatMap((path) => {
      const tool = checkTool(path)
      return tool === undefined ? [] : [{ tool, path }]
    })
    .sort((a, b) => a.tool.localeCompare(b.tool) || a.path.localeCompare(b.path))
}

/** The distinct tool names, in listing order. */
export function checkTools(checks: readonly StaticCheck[]): string[] {
  return [...new Set(checks.map((check) => check.tool))]
}
