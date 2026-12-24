import { describe, expect, it } from 'vitest'

import { DEFAULT_MAX_COST_USD } from './rules/limits-parse.mts'
import { parseMaxCost, resolveLimits } from './limits-settings.mts'
import { NO_CONFIGS, parseRepoConfig, type RepoConfigs } from './rules/config.mts'

const file = (limits: unknown) =>
  parseRepoConfig(JSON.stringify(limits === undefined ? {} : { limits }), 'f.json', 'repo')

const configs = (repo?: unknown, owner?: unknown): RepoConfigs => ({
  ...NO_CONFIGS,
  byRepo: repo === undefined ? new Map() : new Map([['acme/widgets', file(repo)]]),
  byOwner: owner === undefined ? new Map() : new Map([['acme', file(owner)]]),
})

const DEFAULTS = {
  runTimeoutSeconds: 1800,
  selectTimeoutSeconds: 120,
  contextDeadlineSeconds: 60,
  codexCommandIdleSeconds: 120,
  pillarJobs: 3,
  reviewJobs: 3,
}

describe('resolveLimits', () => {
  it('has the default ceiling when no machine file sets one', () => {
    expect(resolveLimits(NO_CONFIGS, 'acme/widgets')).toEqual({
      ...DEFAULTS,
      maxCostUsd: DEFAULT_MAX_COST_USD,
      maxCostFrom: null,
      from: null,
    })
    expect(resolveLimits(configs({}), 'acme/widgets')).toEqual({
      ...DEFAULTS,
      maxCostUsd: DEFAULT_MAX_COST_USD,
      maxCostFrom: null,
      from: null,
    })
  })

  it('takes the machine repo file over the machine owner file', () => {
    const both = configs({ maxCostUsd: 2 }, { maxCostUsd: 9 })
    expect(resolveLimits(both, 'acme/widgets')).toEqual({
      ...DEFAULTS,
      maxCostUsd: 2,
      maxCostFrom: 'machine repo',
      from: 'machine repo',
    })
    expect(resolveLimits(both, 'acme')).toEqual({
      ...DEFAULTS,
      maxCostUsd: 9,
      maxCostFrom: 'machine owner',
      from: 'machine owner',
    })
  })

  it('resolves each whole-number limit from the layers that set it', () => {
    const both = configs(
      { runTimeoutSeconds: 600, pillarJobs: 5 },
      { selectTimeoutSeconds: 30, contextDeadlineSeconds: 90 },
    )
    expect(resolveLimits(both, 'acme/widgets')).toEqual({
      runTimeoutSeconds: 600,
      selectTimeoutSeconds: 30,
      contextDeadlineSeconds: 90,
      codexCommandIdleSeconds: 120,
      pillarJobs: 5,
      reviewJobs: 3,
      maxCostUsd: DEFAULT_MAX_COST_USD,
      maxCostFrom: null,
      from: 'machine repo',
    })
    expect(resolveLimits(both, 'acme')).toMatchObject({
      selectTimeoutSeconds: 30,
      contextDeadlineSeconds: 90,
      runTimeoutSeconds: 1800,
    })
  })

  it('resolves each key from the narrowest layer that sets that key', () => {
    const both = configs(
      { pillarJobs: 5 },
      { maxCostUsd: 9, pillarJobs: 2, runTimeoutSeconds: 600 },
    )
    expect(resolveLimits(both, 'acme/widgets')).toEqual({
      ...DEFAULTS,
      maxCostUsd: 9,
      runTimeoutSeconds: 600,
      pillarJobs: 5,
      maxCostFrom: 'machine owner',
      from: 'machine repo',
    })
  })

  it('falls back to the owner file', () => {
    expect(resolveLimits(configs(undefined, { maxCostUsd: 9 }), 'acme/widgets')).toEqual({
      ...DEFAULTS,
      maxCostUsd: 9,
      maxCostFrom: 'machine owner',
      from: 'machine owner',
    })
  })
})

describe('parseMaxCost', () => {
  it('is absent when the flag is', () => {
    expect(parseMaxCost(undefined)).toBeUndefined()
  })

  it('reads dollars', () => {
    expect(parseMaxCost('1.5')).toBe(1.5)
  })

  it.each(['0', '-2', 'abc', '', ' ', 'Infinity', 'NaN'])('rejects %j', (value) => {
    expect(() => parseMaxCost(value)).toThrow('--max-cost must be a number')
  })
})

describe('resolveLimits stallTimeoutSeconds', () => {
  it('is absent unless a machine layer sets it', () => {
    expect(resolveLimits(configs({ pillarJobs: 2 }), 'acme/widgets')).not.toHaveProperty(
      'stallTimeoutSeconds',
    )
  })

  it('resolves it below the run timeout, whichever layers set the two', () => {
    expect(resolveLimits(configs({ stallTimeoutSeconds: 300 }), 'acme/widgets')).toMatchObject({
      stallTimeoutSeconds: 300,
      runTimeoutSeconds: 1800,
    })
    const split = configs({ stallTimeoutSeconds: 300 }, { runTimeoutSeconds: 600 })
    expect(resolveLimits(split, 'acme/widgets')).toMatchObject({
      stallTimeoutSeconds: 300,
      runTimeoutSeconds: 600,
    })
  })

  it('throws a configuration error naming both keys and layers when stall is not below run', () => {
    expect(() => resolveLimits(configs({ stallTimeoutSeconds: 1800 }), 'acme/widgets')).toThrow(
      'limits.stallTimeoutSeconds (1800, from the machine repo) must be less than limits.runTimeoutSeconds (1800, from the built-in default)',
    )
    const split = configs({ stallTimeoutSeconds: 700 }, { runTimeoutSeconds: 600 })
    expect(() => resolveLimits(split, 'acme/widgets')).toThrow(
      'limits.stallTimeoutSeconds (700, from the machine repo) must be less than limits.runTimeoutSeconds (600, from the machine owner)',
    )
  })
})

it('requires the full Codex stall window to extend the ordinary one and stay below the run cap', () => {
  const owner = { stallTimeoutSeconds: 300, runTimeoutSeconds: 900 }
  for (const codexFullStallTimeoutSeconds of [300, 900]) {
    expect(() =>
      resolveLimits(configs({ codexFullStallTimeoutSeconds }, owner), 'acme/widgets'),
    ).toThrow('limits.codexFullStallTimeoutSeconds')
  }
})

it('resolves the idle window after a Codex command and keeps it below the run cap', () => {
  expect(
    resolveLimits(configs({ codexCommandIdleSeconds: 300 }), 'acme/widgets')
      .codexCommandIdleSeconds,
  ).toBe(300)
  expect(() =>
    resolveLimits(
      configs({ codexCommandIdleSeconds: 900 }, { runTimeoutSeconds: 600 }),
      'acme/widgets',
    ),
  ).toThrow(
    'limits.codexCommandIdleSeconds (900, from the machine repo) must be less than limits.runTimeoutSeconds (600, from the machine owner)',
  )
})

it('rejects an idle window outside its range', () => {
  for (const codexCommandIdleSeconds of [59, 3601, 90.5]) {
    const config = file({ codexCommandIdleSeconds })
    expect(config.limits).toBeUndefined()
    expect(config.problems.join()).toContain('limits.codexCommandIdleSeconds')
  }
})

it('keeps a short run timeout valid when no idle window is configured', () => {
  expect(resolveLimits(configs({ runTimeoutSeconds: 60 }), 'acme/widgets')).toMatchObject({
    runTimeoutSeconds: 60,
    codexCommandIdleSeconds: 120,
  })
})
