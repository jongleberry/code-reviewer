import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { benchPlugins } from './plugin-settings.mts'
import { assertOneRulesSource, loadRulesDir, overrideLabels, rulesOverride } from './rules-dir.mts'

const FIXTURE = join(import.meta.dirname, 'fixtures', 'rules-dir')
const LISTED = JSON.stringify([
  { id: 'ratchet-code@m', version: '1', enabled: true, scope: 'user', installPath: '/p/code' },
  { id: 'other@m', version: '1', enabled: true, scope: 'user', installPath: '/p/other' },
])

describe('loadRulesDir', () => {
  it('reads the rule plugins of a ratchet-stack layout and ignores other plugins', () => {
    const override = loadRulesDir(FIXTURE)
    expect(override.installs).toEqual([
      { name: 'ratchet-code', installPath: join(FIXTURE, 'plugins', 'ratchet-code') },
    ])
    expect(override.pluginDirs).toEqual([join(FIXTURE, 'plugins', 'ratchet-code')])
  })

  it('reads plugin folders placed directly in the directory', () => {
    const override = loadRulesDir(join(FIXTURE, 'plugins'))
    expect(override.installs.map((install) => install.name)).toEqual(['ratchet-code'])
  })

  it('names a missing directory and a directory with no rule plugins', () => {
    expect(() => loadRulesDir(join(FIXTURE, 'nope'))).toThrow('does not exist')
    expect(() => loadRulesDir(join(FIXTURE, 'plugins', 'other'))).toThrow('holds no rule plugins')
  })
})

describe('loadRulesDir manifests', () => {
  it('names a manifest that is not valid JSON', () => {
    // Invalid JSON cannot sit in the repository: the formatter check parses every .json file.
    const root = mkdtempSync(join(process.env.TMPDIR ?? '/var/tmp', 'rules-dir-'))
    try {
      mkdirSync(join(root, 'bad', '.claude-plugin'), { recursive: true })
      mkdirSync(join(root, 'bad', 'skills'))
      writeFileSync(join(root, 'bad', '.claude-plugin', 'plugin.json'), '{ not json')
      expect(() => loadRulesDir(root)).toThrow('is not valid JSON')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('falls back to the folder name when the manifest names no plugin', () => {
    const override = loadRulesDir(join(FIXTURE, '..', 'rules-dir-unnamed'))
    expect(override.installs.map((install) => install.name)).toEqual(['ratchet-code'])
  })
})

describe('rulesOverride', () => {
  it('is absent without the flag', () => {
    expect(rulesOverride('bench', {})).toBeUndefined()
  })

  it('refuses --record: an override run is never recorded', () => {
    expect(() => rulesOverride('bench', { 'rules-dir': FIXTURE, record: 'r.json' })).toThrow(
      'cannot be combined with --record',
    )
  })

  it('refuses --no-rules, which loads no plugin', () => {
    expect(() => rulesOverride('bench', { 'rules-dir': FIXTURE, 'no-rules': true })).toThrow(
      '--no-rules',
    )
  })
})

describe('benchPlugins with an override', () => {
  it('offers the override installs, switches every installed plugin off and passes the plugin dirs', async () => {
    const override = loadRulesDir(FIXTURE)
    const result = await benchPlugins(
      async () => LISTED,
      '/cwd',
      true,
      () => {},
      override,
    )
    expect(result.installs).toEqual(override.installs)
    expect(result.settings).toEqual({
      enabledPlugins: { 'ratchet-code@m': false, 'other@m': false },
    })
    expect(result.pluginDirs).toEqual(override.pluginDirs)
    expect(result.labels).toEqual(overrideLabels(override))
  })

  it('loads no override plugin for a control run', async () => {
    const override = loadRulesDir(FIXTURE)
    const result = await benchPlugins(
      async () => LISTED,
      '/cwd',
      false,
      () => {},
      override,
    )
    expect(result.pluginDirs).toBeUndefined()
    expect(result.labels).toEqual([])
  })

  it('fails when the installed plugins cannot be listed, so both sets never load', async () => {
    const failing = async () => {
      throw new Error('no claude')
    }
    await expect(
      benchPlugins(failing, '/cwd', true, () => {}, loadRulesDir(FIXTURE)),
    ).rejects.toThrow('no claude')
  })
})

describe('assertOneRulesSource', () => {
  it('accepts results from one source, or none', () => {
    expect(() => assertOneRulesSource('x', [])).not.toThrow()
    expect(() => assertOneRulesSource('x', [undefined, undefined])).not.toThrow()
    expect(() => assertOneRulesSource('x', ['/a', '/a'])).not.toThrow()
  })

  it('names the sources when installed plugins and an override, or two overrides, are mixed', () => {
    expect(() => assertOneRulesSource('The results in o', ['/a', undefined])).toThrow(
      'The results in o hold results from different rule sources (/a, installed plugins)',
    )
    expect(() => assertOneRulesSource('x', ['/a', '/b'])).toThrow('(/a, /b)')
  })
})
