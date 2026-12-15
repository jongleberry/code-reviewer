import { describe, expect, it } from 'vitest'

import { resolveRun } from '../settings.mts'
import { parseRepoConfig, type RepoConfigs } from './config.mts'
import { DEFAULT_RUN, parseRun } from './run-parse.mts'

function parsed(raw: unknown) {
  const problems: string[] = []
  return { run: parseRun(raw, 'acme.json run', problems), problems }
}

describe('parseRun', () => {
  it('ignores the old switches and retired identity rule', () => {
    expect(
      parsed({ rules: { 'not-app-identity': true }, hold: ['not-app-identity', 'flagged'] }),
    ).toEqual({
      run: {
        hold: ['flagged'],
        removed: [
          'acme.json run rules',
          'acme.json run rules.not-app-identity',
          'acme.json run hold.not-app-identity',
        ],
      },
      problems: [],
    })
  })

  it('rejects obsolete size and path keys even inside legacy switches', () => {
    expect(
      parsed({
        rules: { 'risky-change': false, 'large-change': true, 'text-too-long': false },
        riskyPaths: [],
        largeChange: {},
      }).problems,
    ).toEqual([
      'acme.json run: unknown key "riskyPaths" ignored',
      'acme.json run: unknown key "largeChange" ignored',
      'acme.json run rules: unknown key "risky-change" ignored',
      'acme.json run rules: unknown key "large-change" ignored',
      'acme.json run rules: unknown key "text-too-long" ignored',
    ])
  })

  it('ignores the retired rules value even when it is not a map', () => {
    expect(parsed({ rules: [] })).toEqual({
      run: { removed: ['acme.json run rules'] },
      problems: [],
    })
  })

  it('has no run for an absent key', () => {
    expect(parsed(undefined)).toEqual({ run: undefined, problems: [] })
  })

  it('reports each invalid entry', () => {
    expect(parsed({ hold: ['typo', false] }).problems).toEqual([
      'acme.json run hold: unknown rule "typo"',
      'acme.json run hold: unknown rule false',
    ])
  })

  it('reports a section of the wrong type', () => {
    expect(parsed('x').problems).toEqual(['acme.json run: must be an object'])
    expect(parsed({ hold: 'flagged' }).problems).toEqual(['acme.json run hold: must be an array'])
  })
})

describe('run in a config file', () => {
  it('is read from machine files and ignored from the repository file', () => {
    const text = JSON.stringify({ run: { hold: ['cut-short'] } })
    expect(parseRepoConfig(text, 'acme/a.json').run).toEqual({ hold: ['cut-short'] })
    expect(parseRepoConfig(text, 'acme.json', 'owner').run?.hold).toEqual(['cut-short'])
    const target = parseRepoConfig(text, '.code-reviewer.json', 'target')
    expect(target.run).toBeUndefined()
    expect(target.problems).toEqual(['.code-reviewer.json: run settings are machine-only; ignored'])
  })
})

describe('resolveRun', () => {
  const configs: RepoConfigs = {
    byOwner: new Map([
      ['acme', parseRepoConfig('{"run":{"hold":["cut-short"]}}', 'acme.json', 'owner')],
    ]),
    byRepo: new Map([['acme/a', parseRepoConfig('{"run":{"hold":[]}}', 'acme/a.json')]]),
    problems: [],
  }

  it('uses the defaults when no machine file sets run', () => {
    expect(resolveRun({ ...configs, byOwner: new Map(), byRepo: new Map() }, 'acme/b')).toEqual(
      DEFAULT_RUN,
    )
  })

  it('lets the repository file win over the owner file, for the whole key', () => {
    const run = resolveRun(configs, 'acme/a')
    expect(run.hold).toEqual([])
  })

  it('uses the owner file for a repository without its own', () => {
    expect(resolveRun(configs, 'acme/b').hold).toEqual(['cut-short'])
  })

  it.each([
    [{ rules: { 'unclear-intent': false } }, 'rules'],
    [{ hold: ['not-app-identity'] }, 'hold.not-app-identity'],
  ] as const)('inherits owner holds when a repo only sets %j', (run, key) => {
    const stale = parseRepoConfig(JSON.stringify({ run }), 'acme/c.json')
    const withStale = { ...configs, byRepo: new Map([['acme/c', stale]]) }
    expect(resolveRun(withStale, 'acme/c')).toEqual({
      hold: ['cut-short'],
      removed: [`acme/c.json run ${key}`],
    })
  })
})
