import { describe, expect, it, vi } from 'vitest'

import { NO_CONFIGS, parseRepoConfig, type RepoConfigs } from './rules/config.mts'
import {
  DEFAULT_LABELS,
  repoSettings,
  resolveApprovalCheck,
  reviewSettings,
  settingLayers,
  settingsProblems,
} from './settings.mts'

const ORG = parseRepoConfig(
  JSON.stringify({
    labels: { requested: 'org requested', approval: 'org approval' },
    checkRun: { name: 'Org review' },
  }),
  'Acme.json',
  'owner',
)
const REPO = parseRepoConfig(
  JSON.stringify({ labels: { approval: 'repo approval' }, checkRun: { name: 'Repo review' } }),
  'Acme/web.json',
)

const CONFIGS: RepoConfigs = {
  byOwner: new Map([['acme', ORG]]),
  byRepo: new Map([['acme/web', REPO]]),
  problems: [
    'Acme.json labels: unknown key "x" ignored',
    'Acme/web.json: bad',
    'Acmeish.json: bad',
  ],
}

describe('reviewSettings', () => {
  it('defaults every label and has no check run for an unconfigured repository', () => {
    expect(reviewSettings(CONFIGS, 'other/web')).toEqual({
      labels: DEFAULT_LABELS,
      checkRun: null,
    })
    expect(DEFAULT_LABELS).toEqual({
      requested: 'final-review:requested',
      processing: 'final-review:in-progress',
      completed: 'final-review:complete',
      held: 'final-review:held',
      approval: 'final-review:approved',
    })
  })

  it('applies the owner file to its repositories and to the owner alone', () => {
    const expected = {
      labels: { ...DEFAULT_LABELS, requested: 'org requested', approval: 'org approval' },
      checkRun: { name: 'Org review' },
    }
    expect(reviewSettings(CONFIGS, 'acme/api')).toEqual(expected)
    expect(reviewSettings(CONFIGS, 'acme')).toEqual(expected)
  })

  it('lets the repository file override the owner file per key, case-insensitively', () => {
    expect(reviewSettings(CONFIGS, 'Acme/Web')).toEqual({
      labels: { ...DEFAULT_LABELS, requested: 'org requested', approval: 'repo approval' },
      checkRun: { name: 'Repo review' },
    })
  })
})

const OWN = parseRepoConfig(
  JSON.stringify({
    labels: { requested: 'own requested', processing: 'own busy', approval: 'own approval' },
    checkRun: { name: 'Own review' },
  }),
  'acme/web/.code-reviewer.json',
)

describe('the repository file layer', () => {
  it('sits under the machine files per key and per label name', () => {
    expect(reviewSettings(CONFIGS, 'acme/web', OWN)).toEqual({
      labels: {
        ...DEFAULT_LABELS,
        requested: 'org requested',
        processing: 'own busy',
        approval: 'repo approval',
      },
      checkRun: { name: 'Repo review' },
    })
    expect(settingLayers(CONFIGS, 'acme/web', OWN)).toEqual({
      labels: {
        requested: 'machine owner',
        processing: 'repository file',
        completed: 'default',
        held: 'default',
        approval: 'machine repo',
      },
      checkRun: 'machine repo',
    })
  })

  it('applies when no machine file exists, and never to an owner scope', () => {
    expect(reviewSettings(NO_CONFIGS, 'acme/web', OWN)).toEqual({
      labels: {
        ...DEFAULT_LABELS,
        requested: 'own requested',
        processing: 'own busy',
        approval: 'own approval',
      },
      checkRun: { name: 'Own review' },
    })
    expect(reviewSettings(NO_CONFIGS, 'acme', OWN)).toEqual({
      labels: DEFAULT_LABELS,
      checkRun: null,
    })
    expect(settingLayers(NO_CONFIGS, 'acme', OWN).checkRun).toBeNull()
    expect(settingLayers(NO_CONFIGS, 'acme/web', OWN).checkRun).toBe('repository file')
  })

  it('is read through repoSettings', async () => {
    const targetConfig = vi.fn(async () => ({ config: OWN, problems: [] }))
    const settings = await repoSettings({ configs: () => NO_CONFIGS, targetConfig }, 'acme/web')
    expect(settings.checkRun).toEqual({ name: 'Own review' })
    expect(targetConfig).toHaveBeenCalledWith('acme/web')
  })
})

describe('resolveApprovalCheck', () => {
  const configs: RepoConfigs = {
    byOwner: new Map([['acme', { consumes: [], approvalCheck: false, problems: [] }]]),
    byRepo: new Map([
      ['acme/on', { consumes: [], approvalCheck: true, problems: [] }],
      ['acme/plain', { consumes: [], problems: [] }],
    ]),
    problems: [],
  }

  it('is off without a machine value', () => {
    expect(resolveApprovalCheck(NO_CONFIGS, 'acme/web')).toEqual({ enabled: false, from: null })
  })

  it('takes the repository value over the owner value', () => {
    expect(resolveApprovalCheck(configs, 'acme/on')).toEqual({
      enabled: true,
      from: 'machine repo',
    })
    expect(resolveApprovalCheck(configs, 'acme/plain')).toEqual({
      enabled: false,
      from: 'machine owner',
    })
    expect(resolveApprovalCheck(configs, 'acme').enabled).toBe(false)
  })
})

describe('settingsProblems', () => {
  it('matches the owner files in every accepted format, and no other owner', () => {
    const configs: RepoConfigs = {
      ...CONFIGS,
      problems: [
        'acme.jsonc: bad',
        'acme.json and acme.jsonc: more than one file for the same config; none is used',
        'acmeish.jsonc: bad',
      ],
    }
    expect(settingsProblems(configs, 'acme')).toEqual(configs.problems.slice(0, 2))
  })

  it('lists the problems of the owner file and the owner directory only', () => {
    expect(settingsProblems(CONFIGS, 'ACME')).toEqual([
      'Acme.json labels: unknown key "x" ignored',
      'Acme/web.json: bad',
    ])
  })
})
