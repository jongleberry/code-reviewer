import { describe, expect, it } from 'vitest'

import { requireValidConfig } from '../../cli/config-check.mts'
import { resolveFollowUps } from '../follow-ups-settings.mts'
import { parseRepoConfig, type RepoConfigs } from './config.mts'

const FILE = 'acme/web.json'

describe('parseRepoConfig followUps', () => {
  it('reads the number of rounds, 0 included', () => {
    expect(parseRepoConfig('{"followUps":{"rounds":2}}', FILE).followUps).toEqual({ rounds: 2 })
    expect(parseRepoConfig('{"followUps":{"rounds":0}}', FILE).followUps).toEqual({ rounds: 0 })
    expect(parseRepoConfig('{"followUps":{}}', 'acme.json', 'owner').followUps).toEqual({})
  })

  it.each([
    ['not an object', '"yes"', 'must be an object'],
    ['a count that is not a number', '{"rounds":"one"}', 'must be an integer from 0 to 3'],
    ['a negative count', '{"rounds":-1}', 'must be an integer from 0 to 3'],
    ['a count past the range', '{"rounds":4}', 'must be an integer from 0 to 3'],
    ['a count that is not whole', '{"rounds":1.5}', 'must be an integer from 0 to 3'],
    ['an unknown key', '{"rounds":1,"questions":5}', 'unknown key "questions"'],
  ])('ignores %s with a problem naming the file and key', (_name, value, reason) => {
    const parsed = parseRepoConfig(`{"followUps":${value}}`, FILE)
    expect(parsed.followUps).toBeUndefined()
    expect(parsed.problems).toEqual([expect.stringContaining(`${FILE} followUps`)])
    expect(parsed.problems.join()).toContain(reason)
  })

  it('ignores it in the reviewed repository own file and says it is machine-only', () => {
    const file = 'acme/web/.code-reviewer.json'
    expect(parseRepoConfig('{"followUps":{"rounds":3}}', file, 'target')).toEqual({
      consumes: [],
      problems: [`${file}: followUps is machine-only; ignored`],
    })
  })

  it('stops a command before any work when the value is malformed', async () => {
    const parsed = parseRepoConfig('{"followUps":{"rounds":99}}', FILE)
    const configs: RepoConfigs = {
      byRepo: new Map([['acme/web', parsed]]),
      byOwner: new Map(),
      problems: parsed.problems,
    }
    const deps = { configs: () => configs, targetConfig: async () => ({ problems: [] }) }
    await expect(requireValidConfig(deps as never, 'acme/web')).rejects.toThrow(
      /acme\/web\.json followUps/u,
    )
  })

  it('reserves its name so a configured pillar cannot take it', () => {
    const parsed = parseRepoConfig(
      '{"pillars":{"extra":[{"name":"follow-up","prompt":"x"}]}}',
      FILE,
    )
    expect(parsed.problems.join()).toContain('reserved for the follow-up rounds')
  })
})

describe('resolveFollowUps', () => {
  const configs: RepoConfigs = {
    byOwner: new Map([['acme', { consumes: [], followUps: { rounds: 2 }, problems: [] }]]),
    byRepo: new Map([
      ['acme/off', { consumes: [], followUps: { rounds: 0 }, problems: [] }],
      ['acme/plain', { consumes: [], problems: [] }],
    ]),
    problems: [],
  }

  it('is one round until a machine layer says otherwise', () => {
    expect(
      resolveFollowUps({ byRepo: new Map(), byOwner: new Map(), problems: [] }, 'acme/web'),
    ).toEqual({ rounds: 1, from: null })
  })

  it('takes the value of the highest layer that sets it', () => {
    expect(resolveFollowUps(configs, 'acme/off')).toEqual({ rounds: 0, from: 'machine repo' })
    expect(resolveFollowUps(configs, 'acme/plain')).toEqual({ rounds: 2, from: 'machine owner' })
  })
})
