/** A root file that configures a static check the repository runs. */
export type StaticCheck = { tool: string; path: string }

/** Root file names that configure a tool, matched by prefix. Presence is all the reviewer reads. */
const TOOLS: readonly { tool: string; prefixes: readonly string[] }[] = [
  { tool: 'ast-grep', prefixes: ['sgconfig.yml', 'sgconfig.yaml'] },
  { tool: 'oxlint', prefixes: ['.oxlintrc', 'oxlint.json'] },
  { tool: 'oxfmt', prefixes: ['.oxfmtrc'] },
  { tool: 'ESLint', prefixes: ['.eslintrc', 'eslint.config.'] },
  { tool: 'Biome', prefixes: ['biome.json'] },
  { tool: 'Prettier', prefixes: ['.prettierrc', 'prettier.config.'] },
  { tool: 'jscpd', prefixes: ['.jscpd'] },
  { tool: 'Clippy', prefixes: ['clippy.toml', '.clippy.toml'] },
  { tool: 'rustfmt', prefixes: ['rustfmt.toml', '.rustfmt.toml'] },
  { tool: 'Ruff', prefixes: ['ruff.toml', '.ruff.toml'] },
  { tool: 'Flake8', prefixes: ['.flake8'] },
  { tool: 'golangci-lint', prefixes: ['.golangci'] },
  { tool: 'cspell', prefixes: ['cspell', '.cspell'] },
  { tool: 'pre-commit', prefixes: ['.pre-commit-config'] },
  { tool: 'lefthook', prefixes: ['lefthook', '.lefthook'] },
]

/** The tool a root file name configures, if any. */
export function checkTool(name: string): string | undefined {
  return TOOLS.find(({ prefixes }) => prefixes.some((prefix) => name.startsWith(prefix)))?.tool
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
