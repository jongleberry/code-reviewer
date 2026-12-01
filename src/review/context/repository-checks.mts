import { checkTool } from '../rules/static-checks.mts'
import type { ContextSection, SectionBuilder } from './types.mts'

const WORKFLOWS = '.github/workflows'

/** A root file that configures a check the repository runs: no-mistakes, or a tool the static-check list names. */
const isConfig = (name: string): boolean =>
  name.startsWith('.no-mistakes') || checkTool(name) !== undefined

/**
 * Where this repository configures the checks CI runs, found by file name at the base ref (a pull
 * request cannot add its own). Only names are listed: the model opens a file when a finding is
 * about a rule, limit or style a check may already enforce, as the pillar and verifier prompts say.
 */
export const repositoryChecks: SectionBuilder = {
  name: 'repository-checks',
  async build(input, deps): Promise<ContextSection | null> {
    const lsTree = (path: string | null): Promise<string> =>
      deps
        .exec(
          'git',
          [
            '-C',
            input.tree,
            'ls-tree',
            '--name-only',
            input.baseSha,
            ...(path === null ? [] : [`${path}/`]),
          ],
          { timeoutMs: 30_000 },
        )
        .catch(() => '')
    const names = (text: string): string[] => text.split('\n').filter((name) => name !== '')
    const configs = names(await lsTree(null))
      .filter(isConfig)
      .sort()
    const workflows = names(await lsTree(WORKFLOWS))
    const paths = [...configs, ...workflows]
    if (paths.length === 0) return null
    return {
      title: 'Repository checks',
      body: [
        'Files that configure the checks this repository runs (base ref). Open the one that covers a rule, limit or style before reporting a defect it may already enforce.',
        '',
        ...paths.map((path) => `- \`${path}\``),
      ].join('\n'),
    }
  },
}
