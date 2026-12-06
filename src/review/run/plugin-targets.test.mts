import { chmodSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { filterTargets } from '../targets-settings.mts'
import { checkFile as check, installOf } from './plugin-install-fake-io.mts'
import { loadPluginTargets } from './plugin-targets.mts'

describe('loadPluginTargets', () => {
  it('collects checks from the skills of a listed plugin under <plugin>:<skill>:<name>, sorted', () => {
    const install = installOf('rules', {
      lint: {
        checks: { 'b.md': check('beta', 'When B.', 'Check B.'), 'a.md': check('alpha') },
      },
      other: { checks: { 'c.md': check('gamma') } },
      plain: {},
    })
    const { targets, ignored } = loadPluginTargets([install], ['rules'])
    expect(ignored).toEqual([])
    expect(targets.map(({ name, when, point }) => ({ name, when, point }))).toEqual([
      { name: 'rules:lint:alpha', when: 'A change to a thing.', point: 'Claim to test: it holds.' },
      { name: 'rules:lint:beta', when: 'When B.', point: 'Check B.' },
      {
        name: 'rules:other:gamma',
        when: 'A change to a thing.',
        point: 'Claim to test: it holds.',
      },
    ])
    expect(targets[0]?.source).toBe(
      `rules:lint (${join(install.installPath, 'skills/lint/review-checks/a.md')})`,
    )
  })

  it('names a check by the skill name in SKILL.md, not its directory', () => {
    const install = installOf('rules', { dir: { name: 'renamed', checks: { 'a.md': check('a') } } })
    expect(loadPluginTargets([install], ['rules']).targets.map((t) => t.name)).toEqual([
      'rules:renamed:a',
    ])
  })

  it('reads nothing from a plugin that rulePlugins does not list or that is not installed', () => {
    const install = installOf('rules', { lint: { checks: { 'a.md': check('a') } } })
    expect(loadPluginTargets([install], ['other'])).toEqual({ targets: [], ignored: [] })
    expect(loadPluginTargets([install], ['rules', 'missing']).targets).toHaveLength(1)
    expect(loadPluginTargets([], ['rules'])).toEqual({ targets: [], ignored: [] })
  })

  it('lists a review-checks path that is a file, and keeps the other skills', () => {
    const install = installOf('rules', {
      lint: { checks: { 'a.md': check('a') } },
      other: { checks: { 'b.md': check('b') } },
    })
    const path = join(install.installPath, 'skills/lint/review-checks')
    rmSync(path, { recursive: true })
    writeFileSync(path, 'not a directory')
    const { targets, ignored } = loadPluginTargets([install], ['rules'])
    expect(targets.map((t) => t.name)).toEqual(['rules:other:b'])
    expect(ignored).toEqual([expect.stringContaining(`${path}: could not be listed (`)])
    expect(ignored[0]).toContain('ENOTDIR')
  })

  it.skipIf(process.getuid?.() === 0)('lists a review-checks directory that cannot be read', () => {
    const install = installOf('rules', { lint: { checks: { 'a.md': check('a') } } })
    const path = join(install.installPath, 'skills/lint/review-checks')
    chmodSync(path, 0o000)
    try {
      const { targets, ignored } = loadPluginTargets([install], ['rules'])
      expect(targets).toEqual([])
      expect(ignored).toEqual([expect.stringContaining(`${path}: could not be listed (`)])
    } finally {
      chmodSync(path, 0o755)
    }
  })

  it('ignores malformed declarations, lists them, and keeps the valid ones', () => {
    const install = installOf('rules', {
      lint: {
        checks: {
          'good.md': check('good'),
          'no-frontmatter.md': 'Just text.\n',
          'no-when.md': '---\nname: no-when\n---\n\nBody.\n',
          'long.md': check('long', 'W.', 'x'.repeat(501)),
          'bad-name.md': check('Bad_Name'),
          'two-paragraphs.md': check('two', 'W.', 'One.\n\nTwo.'),
          'zdup.md': check('good'),
          'notes.txt': 'not a check',
        },
      },
      'Odd Skill': { name: 'Odd Skill', checks: { 'a.md': check('a') } },
    })
    const { targets, ignored } = loadPluginTargets([install], ['rules'])
    expect(targets.map((t) => t.name)).toEqual(['rules:lint:good'])
    const base = join(install.installPath, 'skills/lint/review-checks')
    expect(ignored).toEqual([
      `${base}/bad-name.md: name must match [a-z][a-z0-9-]*; ignored`,
      `${base}/long.md: target body is 501 characters; max is 500; ignored`,
      `${base}/no-frontmatter.md: target file must begin with YAML frontmatter; ignored`,
      `${base}/no-when.md: when must be a non-empty string; ignored`,
      `${base}/two-paragraphs.md: target body must be one paragraph; ignored`,
      `${base}/zdup.md: duplicate check name "good"; ignored`,
      `${join(install.installPath, 'skills/Odd Skill/review-checks/a.md')}: "rules:Odd Skill:a" is not a valid check name; ignored`,
    ])
  })

  it('lets two skills declare the same bare name, and a plugin name equal to a built-in one', () => {
    const install = installOf('rules', {
      one: { checks: { 'a.md': check('sibling-keeps-old-shape') } },
      two: { checks: { 'a.md': check('sibling-keeps-old-shape') } },
    })
    const { targets, ignored } = loadPluginTargets([install], ['rules'])
    expect(ignored).toEqual([])
    expect(targets.map((t) => t.name)).toEqual([
      'rules:one:sibling-keeps-old-shape',
      'rules:two:sibling-keeps-old-shape',
    ])
  })

  it('is switched off by the plugin identifier, not by a clashing bare name', () => {
    const install = installOf('rules', { one: { checks: { 'a.md': check('alpha') } } })
    const { targets } = loadPluginTargets([install], ['rules'])
    const builtIn = { name: 'alpha', when: 'W.', point: 'P.' }
    const all = [builtIn, ...targets]
    expect(filterTargets(all, { disabled: ['alpha'] }).map((t) => t.name)).toEqual([
      'rules:one:alpha',
    ])
    expect(filterTargets(all, { disabled: ['rules:one:alpha'] }).map((t) => t.name)).toEqual([
      'alpha',
    ])
    expect(filterTargets(all, { disabled: 'all' })).toEqual([])
  })
})
