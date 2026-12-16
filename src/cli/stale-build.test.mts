import { describe, expect, it } from 'vitest'

import { parseRepoConfig } from '../review/rules/config.mts'
import { unknownKeyProblem } from '../review/rules/unknown-key.mts'
import { requireValidConfig } from './config-check.mts'
import { readBuildInfo, staleBuildHint, type BuildIo } from './stale-build.mts'

const CACHE = '/h/.claude/plugins/cache/ratchet-stack/code-reviewer'
const INSTALLED_FILE = '/h/.claude/plugins/installed_plugins.json'

function io(files: Record<string, string>, root = `${CACHE}/eecc0c25b16b`): BuildIo {
  return {
    root: () => root,
    home: '/h',
    readFile: (path) => {
      const text = files[path]
      if (text === undefined) throw new Error(`ENOENT ${path}`)
      return text
    },
  }
}

const installed = (installPath: unknown) =>
  JSON.stringify({
    plugins: {
      'other@m': [{ installPath: '/x' }],
      'code-reviewer@ratchet-stack': [{ installPath }],
    },
  })

describe('readBuildInfo', () => {
  // Fails if the cache build name is not cut from the path, or the entry is not matched by plugin name.
  it('names the running and installed cache builds when they differ', () => {
    const files = { [INSTALLED_FILE]: installed(`${CACHE}/0049831b9c95`) }
    expect(readBuildInfo(io(files))).toEqual({ running: 'eecc0c25b16b', installed: '0049831b9c95' })
  })

  // Fails if a running directory outside the cache is not shown as its path.
  it('shows the path of a checkout that is not in the plugin cache', () => {
    const files = { [INSTALLED_FILE]: installed(`${CACHE}/0049831b9c95`) }
    expect(readBuildInfo(io(files, '/src/cr')).running).toBe('/src/cr')
  })

  // Fails if the installed build is reported when it is the running one.
  it('leaves out the installed build when it is the running build', () => {
    const files = { [INSTALLED_FILE]: installed(`${CACHE}/eecc0c25b16b`) }
    expect(readBuildInfo(io(files))).toEqual({ running: 'eecc0c25b16b' })
  })

  // Fails if an unreadable file throws instead of leaving the installed build out.
  it('leaves out the installed build when the file is missing', () => {
    expect(readBuildInfo(io({}))).toEqual({ running: 'eecc0c25b16b' })
  })

  // Fails if malformed JSON, a missing plugin entry or a non-string path is not tolerated.
  it.each([
    ['not json', 'nope'],
    ['no plugins key', '{}'],
    ['no code-reviewer entry', '{"plugins":{"a@m":[{"installPath":"/a"}]}}'],
    ['an empty entry list', '{"plugins":{"code-reviewer@m":[]}}'],
    ['a path that is not a string', installed(5)],
  ])('leaves out the installed build for %s', (_name, text) => {
    expect(readBuildInfo(io({ [INSTALLED_FILE]: text })).installed).toBeUndefined()
  })
})

describe('the settings error', () => {
  const deps = (problems: string[]) => ({
    configs: () => ({ byRepo: new Map(), byOwner: new Map(), problems }),
    targetConfig: async () => ({ config: undefined, problems: [] }),
    buildInfo: () => ({ running: 'eecc0c25b16b', installed: '0049831b9c95' }),
  })
  const PROBLEM = unknownKeyProblem('acme.json limits', 'stallTimeoutSeconds')

  // Fails if the hint is dropped, loses either build, or the command stops being stopped.
  it('names both builds after an unknown key and still stops', async () => {
    const error = await requireValidConfig(deps([PROBLEM]) as never, 'acme/web').catch(
      (caught: Error) => caught,
    )
    const message = (error as Error).message
    expect(message).toMatch(
      /^settings invalid: acme\.json limits: unknown key "stallTimeoutSeconds"/u,
    )
    expect(message).toContain('running build eecc0c25b16b, installed build 0049831b9c95')
    expect(message).toContain('pnpm add -g @jongleberry/code-reviewer')
  })

  // Fails if a failed root lookup replaces the settings error or the hint is kept.
  it('keeps the settings error alone when the running build cannot be found', async () => {
    const broken = {
      ...deps([PROBLEM]),
      buildInfo: () => {
        throw new Error('code-reviewer: no .claude-plugin/plugin.json above /x')
      },
    }
    await expect(requireValidConfig(broken as never, 'acme/web')).rejects.toThrow(
      new RegExp(`^settings invalid: ${PROBLEM}$`, 'u'),
    )
  })

  // Fails if the parsers' own unknown-key text stops getting the hint.
  it('adds the hint for the real parser output', async () => {
    const problems = parseRepoConfig('{"limits":{"nope":1}}', 'acme.json').problems
    const error = await requireValidConfig(deps(problems) as never, 'acme/web').catch(
      (caught: Error) => caught,
    )
    expect((error as Error).message).toContain('running build')
  })

  // Fails if the hint is added to every settings error rather than only unknown-key ones.
  it('adds no hint to a problem that is not an unknown key', async () => {
    const problem = 'acme.json labels.requested: must be a string; ignored'
    await expect(requireValidConfig(deps([problem]) as never, 'acme/web')).rejects.toThrow(
      new RegExp(`^settings invalid: ${problem}$`, 'u'),
    )
  })
})

describe('staleBuildHint', () => {
  // Fails if the installed build is printed as undefined or the clause is kept when it is unknown.
  it('names only the running build when the installed one is unknown', () => {
    const hint = staleBuildHint({ running: '/src/cr' })
    expect(hint).toContain('running build /src/cr;')
    expect(hint).not.toContain('installed build')
  })
})
