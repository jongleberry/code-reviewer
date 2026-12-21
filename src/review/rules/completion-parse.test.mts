import { describe, expect, it } from 'vitest'

import { requireValidConfig } from '../../cli/config-check.mts'
import { resolveCompletion } from '../completion-settings.mts'
import { parseRepoConfig, type RepoConfigs } from './config.mts'

const FILE = 'acme/web.json'

describe('parseRepoConfig completion', () => {
  it('reads the cap, 0 included', () => {
    expect(parseRepoConfig('{"completion":{"maxSubagents":2}}', FILE).completion).toEqual({
      maxSubagents: 2,
    })
    expect(parseRepoConfig('{"completion":{"maxSubagents":0}}', FILE).completion).toEqual({
      maxSubagents: 0,
    })
    expect(parseRepoConfig('{"completion":{}}', 'acme.json', 'owner').completion).toEqual({})
  })

  it.each([
    ['not an object', '"yes"', 'must be an object'],
    ['a cap that is not a number', '{"maxSubagents":"3"}', 'must be an integer from 0 to 6'],
    ['a negative cap', '{"maxSubagents":-1}', 'must be an integer from 0 to 6'],
    ['a cap past the range', '{"maxSubagents":7}', 'must be an integer from 0 to 6'],
    ['a cap that is not whole', '{"maxSubagents":1.5}', 'must be an integer from 0 to 6'],
    ['an unknown key', '{"maxSubagents":1,"files":5}', 'unknown key "files"'],
  ])('ignores %s with a problem naming the file and key', (_name, value, reason) => {
    const parsed = parseRepoConfig(`{"completion":${value}}`, FILE)
    expect(parsed.completion).toBeUndefined()
    expect(parsed.problems).toEqual([expect.stringContaining(`${FILE} completion`)])
    expect(parsed.problems.join()).toContain(reason)
  })

  it('ignores it in the reviewed repository own file and says it is machine-only', () => {
    const file = 'acme/web/.code-reviewer.json'
    expect(parseRepoConfig('{"completion":{"maxSubagents":3}}', file, 'target')).toEqual({
      consumes: [],
      problems: [`${file}: completion is machine-only; ignored`],
    })
  })

  it('stops a command before any work when the value is malformed', async () => {
    const parsed = parseRepoConfig('{"completion":{"maxSubagents":99}}', FILE)
    const configs: RepoConfigs = {
      byRepo: new Map([['acme/web', parsed]]),
      byOwner: new Map(),
      problems: parsed.problems,
    }
    const deps = { configs: () => configs, targetConfig: async () => ({ problems: [] }) }
    await expect(requireValidConfig(deps as never, 'acme/web')).rejects.toThrow(
      /acme\/web\.json completion/u,
    )
  })

  it('reserves its name so a configured pillar cannot take it', () => {
    const parsed = parseRepoConfig(
      '{"pillars":{"extra":[{"name":"completion","prompt":"x"}]}}',
      FILE,
    )
    expect(parsed.problems.join()).toContain('reserved for the completion pass')
  })
})

describe('resolveCompletion', () => {
  const configs: RepoConfigs = {
    byOwner: new Map([['acme', { consumes: [], completion: { maxSubagents: 2 }, problems: [] }]]),
    byRepo: new Map([
      ['acme/off', { consumes: [], completion: { maxSubagents: 0 }, problems: [] }],
      ['acme/plain', { consumes: [], problems: [] }],
    ]),
    problems: [],
  }

  it('is 3 subagents until a machine layer says otherwise', () => {
    expect(
      resolveCompletion({ byRepo: new Map(), byOwner: new Map(), problems: [] }, 'acme/web'),
    ).toEqual({ maxSubagents: 3, from: null })
  })

  it('takes the value of the highest layer that sets it', () => {
    expect(resolveCompletion(configs, 'acme/off')).toEqual({
      maxSubagents: 0,
      from: 'machine repo',
    })
    expect(resolveCompletion(configs, 'acme/plain')).toEqual({
      maxSubagents: 2,
      from: 'machine owner',
    })
  })
})
