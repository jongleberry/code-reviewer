import { describe, expect, it } from 'vitest'

import { resolveRun } from '../settings.mts'
import { parseRepoConfig, type RepoConfigs } from './config.mts'
import { DEFAULT_RUN, parseRun } from './run-parse.mts'

function parsed(raw: unknown) {
  const problems: string[] = []
  return { run: parseRun(raw, 'acme.json run', problems), problems }
}

describe('parseRun', () => {
  it('reads rule switches', () => {
    expect(parsed({ rules: { 'not-app-identity': false, 'cut-short': true } })).toEqual({
      run: { rules: { 'not-app-identity': false, 'cut-short': true } },
      problems: [],
    })
  })

  it('accepts the removed settings without a problem, and names each', () => {
    const stale = {
      rules: { 'risky-change': false, 'large-change': true, 'text-too-long': false },
      riskyPaths: ['*.tf'],
      largeChange: { files: 500, lines: 10000 },
    }
    expect(parsed(stale)).toEqual({
      run: {
        rules: {},
        removed: [
          'acme.json run rules.risky-change',
          'acme.json run rules.large-change',
          'acme.json run rules.text-too-long',
          'acme.json run riskyPaths',
          'acme.json run largeChange',
        ],
      },
      problems: [],
    })
  })

  it('has no run for an absent key', () => {
    expect(parsed(undefined)).toEqual({ run: undefined, problems: [] })
  })

  it('reports an unknown rule name, a non-boolean switch and an unknown key', () => {
    const { problems } = parsed({ rules: { 'no-such-rule': true, 'cut-short': 'no' }, extra: 1 })
    expect(problems).toEqual([
      'acme.json run: unknown key "extra" ignored',
      'acme.json run rules: unknown key "no-such-rule" ignored',
      'acme.json run rules: "cut-short" must be true or false',
    ])
  })

  it('reports a section of the wrong type', () => {
    expect(parsed('x').problems).toEqual(['acme.json run: must be an object'])
    expect(parsed({ rules: [] }).problems).toEqual(['acme.json run rules: must be an object'])
  })
})

describe('run in a config file', () => {
  it('is read from machine files and ignored from the repository file', () => {
    const text = JSON.stringify({ run: { rules: { 'cut-short': false } } })
    expect(parseRepoConfig(text, 'acme/a.json').run).toEqual({ rules: { 'cut-short': false } })
    expect(parseRepoConfig(text, 'acme.json', 'owner').run?.rules).toEqual({ 'cut-short': false })
    const target = parseRepoConfig(text, '.code-reviewer.json', 'target')
    expect(target.run).toBeUndefined()
    expect(target.problems).toEqual(['.code-reviewer.json: run settings are machine-only; ignored'])
  })
})

describe('resolveRun', () => {
  const configs: RepoConfigs = {
    byOwner: new Map([
      ['acme', parseRepoConfig('{"run":{"rules":{"cut-short":false}}}', 'acme.json', 'owner')],
    ]),
    byRepo: new Map([
      ['acme/a', parseRepoConfig('{"run":{"rules":{"not-app-identity":false}}}', 'acme/a.json')],
    ]),
    problems: [],
  }

  it('uses the defaults when no machine file sets run', () => {
    expect(resolveRun({ ...configs, byOwner: new Map(), byRepo: new Map() }, 'acme/b')).toEqual(
      DEFAULT_RUN,
    )
  })

  it('lets the repository file win over the owner file, for the whole key', () => {
    const run = resolveRun(configs, 'acme/a')
    expect(run.rules['not-app-identity']).toBe(false)
    expect(run.rules['cut-short']).toBe(true)
  })

  it('uses the owner file for a repository without its own', () => {
    expect(resolveRun(configs, 'acme/b').rules['cut-short']).toBe(false)
  })

  it('carries the removed settings the chosen file sets', () => {
    const stale = parseRepoConfig('{"run":{"riskyPaths":[]}}', 'acme/c.json')
    const withStale = { ...configs, byRepo: new Map([['acme/c', stale]]) }
    expect(resolveRun(withStale, 'acme/c').removed).toEqual(['acme/c.json run riskyPaths'])
  })
})
