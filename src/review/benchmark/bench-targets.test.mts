import { describe, expect, it } from 'vitest'

import { checkFile, installOf } from '../run/plugin-install-fake-io.mts'
import { loadTargets } from '../targets.mts'
import { benchTargets } from './bench-targets.mts'

const references = new URL('../../../skills/review/references', import.meta.url).pathname
const listing = (...installs: Array<{ name: string; installPath: string }>) =>
  JSON.stringify(
    installs.map((install) => ({
      id: `${install.name}@m`,
      version: '1',
      enabled: true,
      scope: 'user',
      installPath: install.installPath,
    })),
  )

function depsOf(exec: (command: string, args: string[]) => Promise<string>) {
  const logs: string[] = []
  return { deps: { exec, log: (line: string) => void logs.push(line) }, logs }
}

describe('benchTargets', () => {
  it('returns the built-in checks, then those the default rule plugins declare', async () => {
    const lint = installOf('ratchet-code', {
      'lint-rule-authoring': { checks: { 'a.md': checkFile('a'), 'bad.md': 'no frontmatter' } },
    })
    const unlisted = installOf('not-a-rule-plugin', { x: { checks: { 'b.md': checkFile('b') } } })
    const { deps, logs } = depsOf(async () => listing(lint, unlisted))
    const found = await benchTargets(deps, references)
    expect(found.map((target) => target.name)).toEqual([
      ...loadTargets(references).map((target) => target.name),
      'ratchet-code:lint-rule-authoring:a',
    ])
    expect(logs).toHaveLength(1)
    expect(logs[0]).toContain('targets: ')
    expect(logs[0]).toContain('bad.md')
  })

  it('returns only the built-in checks, and says so, when the plugins cannot be listed', async () => {
    const failing = depsOf(async () => {
      throw new Error('claude missing')
    })
    expect(await benchTargets(failing.deps, references)).toEqual(loadTargets(references))
    expect(failing.logs).toEqual(['targets: plugin checks not loaded: claude missing'])
    const odd = depsOf(async () => {
      throw 'plain'
    })
    await benchTargets(odd.deps, references)
    expect(odd.logs).toEqual(['targets: plugin checks not loaded: plain'])
  })

  it('reads the default references folder when none is given', async () => {
    const found = await benchTargets(depsOf(async () => '[]').deps)
    expect(found.map((target) => target.name)).toEqual(
      loadTargets(references).map((target) => target.name),
    )
  })
})
