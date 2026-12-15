import { describe, expect, it } from 'vitest'

import { requireReviewModels, resolveModels } from './models-settings.mts'
import { NO_CONFIGS, parseRepoConfig, type RepoConfigs } from './rules/config.mts'

const claude = (model: string) => ({ harness: 'claude', model })
const owner = parseRepoConfig('{"models":{"steps":{"select":"large"}}}', 'acme.json', 'owner')
const repo = parseRepoConfig('{"models":{"steps":{"evidence":"small"}}}', 'acme/web.json')

const CONFIGS: RepoConfigs = {
  byOwner: new Map([['acme', owner]]),
  byRepo: new Map([['acme/web', repo]]),
  problems: [],
}

describe('resolveModels', () => {
  it('is the defaults when no machine layer sets models', () => {
    const { plan, from } = resolveModels(NO_CONFIGS, 'acme/web')
    expect(from).toBeNull()
    expect(plan.steps).toEqual({})
    expect(plan.tiers.large).toEqual([claude('opus')])
  })

  it('takes the highest machine layer whole, the repository file over the owner file', () => {
    expect(resolveModels(CONFIGS, 'acme/web')).toMatchObject({
      from: 'machine repo',
      plan: { steps: { evidence: 'small' } },
    })
    expect(resolveModels(CONFIGS, 'acme/other')).toMatchObject({
      from: 'machine owner',
      plan: { steps: { select: 'large' } },
    })
  })

  it('keeps the machine repository layer when its only step was retired', () => {
    const stale = parseRepoConfig(
      '{"models":{"steps":{"pillar.security":"large"}}}',
      'acme/web.json',
    )
    const configs = { ...CONFIGS, byRepo: new Map([['acme/web', stale]]) }
    const { plan, from } = resolveModels(configs, 'acme/web')
    expect(from).toBe('machine repo')
    expect(plan.steps).toEqual({})
  })

  it('applies the overrides on top', () => {
    const { plan } = resolveModels(CONFIGS, 'acme/web', { evidence: [claude('x')] })
    expect(plan.steps).toEqual({ evidence: [claude('x')] })
  })
})

it('names the machine file supplying a Codex-only evidence plan when a source sets env', () => {
  const codex = { harness: 'codex', model: 'x', readsOutsideCheckout: true } as const
  const models = { steps: { evidence: [codex] } }
  const source = {
    name: 'logs',
    description: 'Logs',
    guide: { file: '/g' },
    commands: ['aws logs'],
    env: { KEY: 'private' },
  }
  const config = { consumes: [], problems: [], models, evidence: [source] }
  const configs = { ...NO_CONFIGS, byOwner: new Map([['acme', config]]) }
  const check = (repo: string, settings: RepoConfigs) =>
    requireReviewModels(settings, repo, undefined, {})
  expect(() => check('acme/web', configs)).toThrow('acme.json models: evidence with env')
  const byRepo = new Map([['acme/web', config]])
  expect(() => check('acme/web', { ...configs, byRepo })).toThrow(
    'acme/web.json models: evidence with env',
  )
})
