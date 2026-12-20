import { describe, expect, it } from 'vitest'

import { parseRepoConfig } from './config.mts'
import { defaultReferencesDir, targetNamesIn } from '../targets.mts'
import { parseTargets } from './targets-parse.mts'

const KNOWN = ['alpha', 'beta']

describe('parseTargets', () => {
  it('accepts absent, empty, disabled list, or disabled: all', () => {
    const problems: string[] = []
    expect(parseTargets(undefined, 'f targets', problems, KNOWN)).toBeUndefined()
    expect(parseTargets({}, 'f targets', problems, KNOWN)).toEqual({})
    expect(parseTargets({ disabled: [] }, 'f targets', problems, KNOWN)).toEqual({ disabled: [] })
    expect(parseTargets({ disabled: ['alpha'] }, 'f targets', problems, KNOWN)).toEqual({
      disabled: ['alpha'],
    })
    expect(parseTargets({ disabled: 'all' }, 'f targets', problems, KNOWN)).toEqual({
      disabled: 'all',
    })
    expect(problems).toEqual([])
  })

  it('accepts a plugin check identifier without knowing the plugin, and rejects a malformed one', () => {
    const problems: string[] = []
    expect(
      parseTargets(
        { disabled: ['alpha', 'ratchet-code:lint-rule-authoring:untraced-name-passes'] },
        'f targets',
        problems,
        KNOWN,
      ),
    ).toEqual({ disabled: ['alpha', 'ratchet-code:lint-rule-authoring:untraced-name-passes'] })
    expect(problems).toEqual([])
    for (const entry of ['a:b', 'a:b:C', 7, 'a:b:c:d']) {
      const bad: string[] = []
      parseTargets({ disabled: [entry] }, 'f targets', bad, KNOWN)
      expect(bad[0]).toContain('unknown target')
    }
    const repeated: string[] = []
    parseTargets({ disabled: ['a:b:c', 'a:b:c'] }, 'f targets', repeated, KNOWN)
    expect(repeated[0]).toContain('listed more than once')
  })

  it('no longer knows the nine moved checks by their bare names, which rule skills declare', () => {
    const known = targetNamesIn(defaultReferencesDir())
    for (const [skill, name] of [
      ['ratchet-code:lint-rule-authoring', 'untraced-name-passes'],
      ['ratchet-code:lint-rule-authoring', 'undecided-input-passes'],
      ['ratchet-code:lint-rule-authoring', 'clean-code-newly-reports'],
      ['ratchet-code:lint-rule-authoring', 'matcher-input-can-occur'],
      ['ratchet-code:static-analysis-checklist', 'gate-scope-has-data'],
      ['ratchet-workflows:change-review', 'restriction-dropped-in-one-pass'],
      ['ratchet-workflows:change-review', 'sibling-keeps-old-shape'],
      ['ratchet-backend:bounded-iteration', 'peers-stand-down'],
      ['ratchet-backend:postgres-locking', 'unneeded-concurrency-guard'],
    ] as const) {
      const problems: string[] = []
      expect(parseTargets({ disabled: [name] }, 'f targets', problems, known)).toBeUndefined()
      expect(problems[0]).toContain(`unknown target "${name}"`)
      const moved: string[] = []
      parseTargets({ disabled: [`${skill}:${name}`] }, 'f targets', moved, known)
      expect(moved).toEqual([])
    }
  })

  it('rejects non-object, unknown keys, bad disabled values, unknown targets, and repeats', () => {
    const run = (raw: unknown, known: readonly string[] = KNOWN) => {
      const problems: string[] = []
      const parsed = parseTargets(raw, 'acme.yaml targets', problems, known)
      return { parsed, problems }
    }
    expect(run('all')).toEqual({
      parsed: undefined,
      problems: ['acme.yaml targets: must be an object; ignored'],
    })
    expect(run({ extra: true }).problems[0]).toContain('unknown key "extra"')
    expect(run({ disabled: 7 }).problems[0]).toContain('must be "all" or an array')
    expect(run({ disabled: ['nope'] }).problems[0]).toContain(
      'acme.yaml targets.disabled: unknown target "nope"; use alpha, beta, or "all"',
    )
    expect(run({ disabled: ['nope'] }, []).problems[0]).toContain('use "all"')
    expect(run({ disabled: ['alpha', 'alpha'] }).problems[0]).toContain('listed more than once')
  })

  it('integrates with parseRepoConfig for both machine and repository files', () => {
    const ok = parseRepoConfig(
      'targets:\n  disabled: [ratchet-backend:postgres-locking:unneeded-concurrency-guard]\n',
      '.code-reviewer.yaml',
      'target',
    )
    expect(ok.problems).toEqual([])
    expect(ok.targets).toEqual({
      disabled: ['ratchet-backend:postgres-locking:unneeded-concurrency-guard'],
    })

    const bad = parseRepoConfig(
      'targets:\n  disabled: [unknown-target]\n',
      '.code-reviewer.yaml',
      'target',
    )
    expect(bad.targets).toBeUndefined()
    expect(bad.problems[0]).toContain('.code-reviewer.yaml targets.disabled: unknown target')
  })
})
