import { describe, expect, it } from 'vitest'

import { requireValidConfig } from '../../cli/config-check.mts'
import { resolveCoverage } from '../coverage-settings.mts'
import { parseRepoConfig, type RepoConfigs } from './config.mts'

const FILE = 'acme/web.json'

describe('parseRepoConfig coverage', () => {
  it('reads the switch and the cap, each optional', () => {
    expect(
      parseRepoConfig('{"coverage":{"enabled":false,"maxSubagents":2}}', FILE).coverage,
    ).toEqual({ enabled: false, maxSubagents: 2 })
    expect(parseRepoConfig('{"coverage":{}}', 'acme.json', 'owner').coverage).toEqual({})
  })

  it.each([
    ['not an object', '"yes"', 'must be an object'],
    ['a switch that is not a boolean', '{"enabled":"yes"}', 'must be true or false'],
    ['a cap of zero', '{"maxSubagents":0}', 'must be an integer from 1 to 6'],
    ['a cap past the range', '{"maxSubagents":7}', 'must be an integer from 1 to 6'],
    ['a cap that is not whole', '{"maxSubagents":1.5}', 'must be an integer from 1 to 6'],
    ['an unknown key', '{"enabled":true,"files":1}', 'unknown key "files"'],
  ])('ignores %s with a problem naming the file and key', (_name, value, reason) => {
    const parsed = parseRepoConfig(`{"coverage":${value}}`, FILE)
    expect(parsed.coverage).toBeUndefined()
    expect(parsed.problems).toEqual([expect.stringContaining(`${FILE} coverage`)])
    expect(parsed.problems.join()).toContain(reason)
  })

  it('ignores it in the reviewed repository own file and says it is machine-only', () => {
    const file = 'acme/web/.code-reviewer.json'
    expect(parseRepoConfig('{"coverage":{"enabled":false}}', file, 'target')).toEqual({
      consumes: [],
      problems: [`${file}: coverage is machine-only; ignored`],
    })
  })

  it('stops a command before any work when the value is malformed', async () => {
    const parsed = parseRepoConfig('{"coverage":{"maxSubagents":99}}', FILE)
    const configs: RepoConfigs = {
      byRepo: new Map([['acme/web', parsed]]),
      byOwner: new Map(),
      problems: parsed.problems,
    }
    const deps = { configs: () => configs, targetConfig: async () => ({ problems: [] }) }
    await expect(requireValidConfig(deps as never, 'acme/web')).rejects.toThrow(
      /acme\/web\.json coverage/u,
    )
  })

  it('reserves its name so a configured pillar cannot take it', () => {
    const parsed = parseRepoConfig('{"pillars":{"extra":[{"name":"coverage","prompt":"x"}]}}', FILE)
    expect(parsed.problems.join()).toContain('reserved for the coverage pass')
  })
})

describe('resolveCoverage', () => {
  const configs: RepoConfigs = {
    byOwner: new Map([['acme', { consumes: [], coverage: { maxSubagents: 5 }, problems: [] }]]),
    byRepo: new Map([
      ['acme/off', { consumes: [], coverage: { enabled: false }, problems: [] }],
      ['acme/plain', { consumes: [], problems: [] }],
    ]),
    problems: [],
  }

  it('is on with three subagents until a machine layer says otherwise', () => {
    expect(
      resolveCoverage({ byRepo: new Map(), byOwner: new Map(), problems: [] }, 'acme/web'),
    ).toEqual({ enabled: true, maxSubagents: 3, from: null })
  })

  it('takes each key from the highest layer that sets it', () => {
    expect(resolveCoverage(configs, 'acme/off')).toEqual({
      enabled: false,
      maxSubagents: 5,
      from: 'machine repo',
    })
    expect(resolveCoverage(configs, 'acme/plain')).toEqual({
      enabled: true,
      maxSubagents: 5,
      from: 'machine owner',
    })
  })
})
