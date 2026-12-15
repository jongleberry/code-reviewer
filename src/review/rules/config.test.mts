import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { configHome, loadRepoConfigs, machineConfigDir, parseRepoConfig } from './config.mts'

const FILE = 'acme/web.json'

describe('parseRepoConfig', () => {
  it('reads consumed repositories with optional paths and via', () => {
    expect(parseRepoConfig('{}', FILE)).toEqual({ consumes: [], problems: [] })
    const text = JSON.stringify({
      consumes: [
        { repo: 'Acme/API', paths: ['src/routes/**'], via: ' HTTP\n API ' },
        { repo: 'acme/schema' },
      ],
    })
    expect(parseRepoConfig(text, FILE)).toEqual({
      consumes: [
        { repo: 'acme/api', paths: ['src/routes/**'], via: 'HTTP API' },
        { repo: 'acme/schema', paths: [], via: '' },
      ],
      problems: [],
    })
  })

  it('reports invalid JSON and non-object files', () => {
    expect(parseRepoConfig('{', FILE).problems).toEqual([`${FILE}: not valid JSON; ignored`])
    expect(parseRepoConfig('[]', FILE).problems).toEqual([
      `${FILE}: must be a JSON object; ignored`,
    ])
  })

  it('reports unknown keys and a non-array consumes', () => {
    expect(parseRepoConfig('{"consume": [], "consumes": {}}', FILE)).toEqual({
      consumes: [],
      problems: [`${FILE}: unknown key "consume" ignored`, `${FILE}: "consumes" must be an array`],
    })
  })

  it('drops bad entries and keeps the good ones', () => {
    const text = JSON.stringify({
      consumes: [
        'acme/api',
        { repo: '../etc' },
        { repo: 'acme/a', paths: 'src/**' },
        { repo: 'acme/b', paths: [''] },
        { repo: 'acme/c', via: 3, extra: true },
      ],
    })
    const where = `${FILE} consumes`
    expect(parseRepoConfig(text, FILE)).toEqual({
      consumes: [{ repo: 'acme/c', paths: [], via: '' }],
      problems: [
        `${where}[0]: needs "repo" as owner/name; entry ignored`,
        `${where}[1]: needs "repo" as owner/name; entry ignored`,
        `${where}[2]: "paths" must be an array of globs; entry ignored`,
        `${where}[3]: "paths" must be an array of globs; entry ignored`,
        `${where}[4]: unknown key "extra" ignored`,
        `${where}[4]: "via" must be a string; ignored`,
      ],
    })
  })
})

describe('parseRepoConfig settings', () => {
  it('reads labels and a check run alongside consumes', () => {
    const text = JSON.stringify({
      labels: { requested: 'go' },
      checkRun: { name: 'Code review' },
      consumes: [{ repo: 'acme/api' }],
    })
    expect(parseRepoConfig(text, FILE)).toEqual({
      consumes: [{ repo: 'acme/api', paths: [], via: '' }],
      labels: { requested: 'go' },
      checkRun: { name: 'Code review' },
      problems: [],
    })
  })

  it('reports settings problems and keeps going past a bad consumes', () => {
    const text = JSON.stringify({ consumes: 3, labels: [], checkRun: { name: '' } })
    expect(parseRepoConfig(text, FILE)).toEqual({
      consumes: [],
      problems: [
        `${FILE} labels: must be an object; ignored`,
        `${FILE} checkRun: "name" must be a non-empty string without quotes or control characters; ignored`,
        `${FILE}: "consumes" must be an array`,
      ],
    })
  })

  it('ignores consumes in an owner file and says so', () => {
    const text = JSON.stringify({ consumes: [{ repo: 'acme/api' }], labels: { held: 'ok' } })
    expect(parseRepoConfig(text, 'acme.json', 'owner')).toEqual({
      consumes: [],
      labels: { held: 'ok' },
      problems: ['acme.json: "consumes" is repo-level only; ignored'],
    })
  })
})

describe('parseRepoConfig evidence', () => {
  const evidence = [
    {
      name: 'aws',
      description: 'Logs.',
      guide: { file: '/guides/aws.md' },
      commands: ['aws logs filter-log-events'],
      env: { AWS_PROFILE: 'readonly' },
    },
  ]

  it('reads evidence sources from a repository file and an owner file', () => {
    const text = JSON.stringify({ evidence })
    expect(parseRepoConfig(text, FILE).evidence).toEqual(evidence)
    expect(parseRepoConfig(text, 'acme.json', 'owner')).toEqual({
      consumes: [],
      evidence,
      problems: [],
    })
  })

  it('names the file in an evidence problem', () => {
    const text = JSON.stringify({ evidence: [{ ...evidence[0], commands: ['aws'] }] })
    expect(parseRepoConfig(text, FILE).problems).toEqual([
      expect.stringContaining(`${FILE} evidence[0]: every command must be`),
    ])
  })

  it('ignores evidence in the reviewed repository own file and says it is machine-only', () => {
    const parsed = parseRepoConfig(
      JSON.stringify({ evidence }),
      'acme/web/.code-reviewer.json',
      'target',
    )
    expect(parsed).toEqual({
      consumes: [],
      problems: ['acme/web/.code-reviewer.json: evidence sources are machine-only; ignored'],
    })
  })

  it('keeps the other keys of a reviewed repository file that also sets evidence', () => {
    const text = JSON.stringify({ evidence, consumes: [{ repo: 'acme/api' }] })
    const parsed = parseRepoConfig(text, 'f', 'target')
    expect(parsed.consumes).toEqual([{ repo: 'acme/api', paths: [], via: '' }])
    expect(parsed.evidence).toBeUndefined()
  })
})

describe('parseRepoConfig references', () => {
  const references = [{ name: 'aws', description: 'AWS docs.', domains: ['docs.aws.amazon.com'] }]

  it('reads references from a repository file and an owner file', () => {
    const text = JSON.stringify({ references })
    expect(parseRepoConfig(text, FILE).references).toEqual(references)
    expect(parseRepoConfig(text, 'acme.json', 'owner').references).toEqual(references)
  })

  it('names the file in a references problem', () => {
    const text = JSON.stringify({ references: [{ ...references[0], domains: ['https://x.com'] }] })
    expect(parseRepoConfig(text, FILE).problems).toEqual([
      expect.stringContaining(`${FILE} references[0]: every domain must be`),
    ])
  })

  it('ignores references in the reviewed repository own file and says they are machine-only', () => {
    const parsed = parseRepoConfig(
      JSON.stringify({ references }),
      'acme/web/.code-reviewer.json',
      'target',
    )
    expect(parsed).toEqual({
      consumes: [],
      problems: ['acme/web/.code-reviewer.json: references are machine-only; ignored'],
    })
  })
})

describe('parseRepoConfig analysis', () => {
  const analysis = [
    {
      name: 'graph',
      description: 'Code graph.',
      guide: { text: 'Use it.' },
      commands: ['graph dependents'],
    },
  ]

  it('reads analysis from a repository file and an owner file', () => {
    const text = JSON.stringify({ analysis })
    expect(parseRepoConfig(text, FILE).analysis).toEqual(analysis)
    expect(parseRepoConfig(text, 'acme.json', 'owner').analysis).toEqual(analysis)
  })

  it('names the file in a problem and drops a grant that is a whole binary', () => {
    const text = JSON.stringify({ analysis: [{ ...analysis[0], commands: ['graph'] }] })
    const parsed = parseRepoConfig(text, FILE)
    expect(parsed.analysis).toBeUndefined()
    expect(parsed.problems).toEqual([expect.stringContaining(`${FILE} analysis[0]:`)])
  })

  it('ignores analysis in a trusted repository file too, since a shell grant is never trusted', () => {
    const file = 'acme/web/.code-reviewer.json'
    expect(parseRepoConfig(JSON.stringify({ analysis }), file, 'trusted')).toEqual({
      consumes: [],
      problems: [`${file}: analysis tools are machine-only; ignored`],
    })
  })

  it('ignores analysis in the reviewed repository own file and says it is machine-only', () => {
    const file = 'acme/web/.code-reviewer.json'
    expect(parseRepoConfig(JSON.stringify({ analysis }), file, 'target')).toEqual({
      consumes: [],
      problems: [`${file}: analysis tools are machine-only; ignored`],
    })
  })
})

describe('parseRepoConfig rulePlugins', () => {
  it('reads a list of plugin names, including an empty one', () => {
    expect(parseRepoConfig('{"rulePlugins":["a","b.c_d-e"]}', FILE).rulePlugins).toEqual([
      'a',
      'b.c_d-e',
    ])
    expect(parseRepoConfig('{"rulePlugins":[]}', 'acme.json', 'owner')).toMatchObject({
      rulePlugins: [],
      problems: [],
    })
  })

  it.each([
    ['not an array', '"a"', 'must be an array of plugin names; ignored'],
    ['a marketplace suffix', '["a@market"]', 'no "@marketplace"'],
    ['an empty name', '[""]', 'each entry must be a plugin name'],
    ['a non-string', '[1]', 'each entry must be a plugin name'],
    ['a repeated name', '["a","b","a"]', '"a" is listed more than once; ignored'],
  ])('ignores the list with a problem for %s', (_case, value, problem) => {
    const parsed = parseRepoConfig(`{"rulePlugins":${value}}`, FILE)
    expect(parsed.rulePlugins).toBeUndefined()
    expect(parsed.problems).toHaveLength(1)
    expect(parsed.problems[0]).toContain(`${FILE} rulePlugins: `)
    expect(parsed.problems[0]).toContain(problem)
  })

  it('ignores it in the reviewed repository own file and says it is machine-only', () => {
    const file = 'acme/web/.code-reviewer.json'
    expect(parseRepoConfig('{"rulePlugins":["a"]}', file, 'target')).toEqual({
      consumes: [],
      problems: [`${file}: rulePlugins is machine-only; ignored`],
    })
  })
})

describe('parseRepoConfig models', () => {
  it('keeps active steps and still rejects unknown steps alongside a retired one', () => {
    const parse = (step: string) =>
      parseRepoConfig(
        JSON.stringify({
          models: { steps: { 'pillar.security': 'obsolete', [step]: 'large' } },
        }),
        FILE,
      )
    expect(parse('select')).toMatchObject({ models: { steps: { select: 'large' } }, problems: [] })
    expect(parse('selecct').problems.join(' ')).toContain('selecct')
  })

  const models = '{"models":{"steps":{"select":"large"},"retry":{"maxWaitSeconds":9}}}'

  it('reads the key from machine files, JSON and YAML alike', () => {
    expect(parseRepoConfig(models, FILE)).toMatchObject({
      models: { steps: { select: 'large' }, retry: { maxWaitSeconds: 9 } },
      problems: [],
    })
    const yaml = 'models:\n  steps:\n    select: large\n'
    expect(parseRepoConfig(yaml, 'acme.yaml', 'owner').models).toEqual({
      steps: { select: 'large' },
    })
  })

  it('names the file and key of a bad value and ignores the key', () => {
    const parsed = parseRepoConfig('{"models":{"steps":{"select":"tiny"}}}', FILE)
    expect(parsed.models).toBeUndefined()
    expect(parsed.problems[0]).toContain(`${FILE} models.steps.select: unknown tier "tiny"`)
  })

  it('ignores it in the reviewed repository own file and says it is machine-only', () => {
    const file = 'acme/web/.code-reviewer.json'
    expect(parseRepoConfig(models, file, 'target')).toEqual({
      consumes: [],
      problems: [`${file}: models is machine-only; ignored`],
    })
  })
})

describe('loadRepoConfigs', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it.each([true, false])(
    'checks inherited learnings candidates with owner models %s',
    (ownerModels) => {
      const dir = mkdtempSync(join(tmpdir(), 'configs-'))
      dirs.push(dir)
      mkdirSync(join(dir, 'acme'))
      const models = JSON.stringify({
        models: {
          tiers: { small: [{ harness: 'agy', model: 'm' }] },
          steps: { select: 'medium', 'pillar.history': 'medium' },
        },
      })
      const service = JSON.stringify({ learnings: { url: 'https://example.com' } })
      writeFileSync(join(dir, ownerModels ? 'acme.json' : FILE), models)
      const combined = { ...JSON.parse(models), ...JSON.parse(service) }
      expect(parseRepoConfig(JSON.stringify(combined), FILE).problems).toEqual([
        expect.stringContaining('step "learnings"'),
      ])
      expect(loadRepoConfigs(dir).problems).toEqual([])
      writeFileSync(join(dir, ownerModels ? FILE : 'acme.json'), service)
      expect(loadRepoConfigs(dir).problems).toEqual([
        expect.stringContaining('acme/web.json models: step "learnings"'),
      ])
    },
  )

  it('reads <owner>/<name>.json files keyed by lowercased owner/name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'configs-'))
    dirs.push(dir)
    mkdirSync(join(dir, 'Acme'))
    writeFileSync(join(dir, 'Acme/Web.json'), '{"consumes":[{"repo":"acme/api"}]}')
    writeFileSync(join(dir, 'Acme/bad.json'), '{')
    writeFileSync(join(dir, 'Acme/notes.md'), 'skipped')
    writeFileSync(join(dir, 'Acme.json'), '{"labels":{"requested":"go"}}')
    writeFileSync(join(dir, 'README.md'), 'skipped')
    const configs = loadRepoConfigs(dir)
    expect([...configs.byRepo.keys()]).toEqual(['acme/web', 'acme/bad'])
    expect(configs.byRepo.get('acme/web')?.consumes).toEqual([
      { repo: 'acme/api', paths: [], via: '' },
    ])
    expect([...configs.byOwner.keys()]).toEqual(['acme'])
    expect(configs.byOwner.get('acme')?.labels).toEqual({ requested: 'go' })
    expect(configs.problems).toEqual(['Acme/bad.json: not valid JSON; ignored'])
  })

  it('reads .jsonc files with comments and trailing commas, under the file stem as key', () => {
    const configs = loadRepoConfigs(join(import.meta.dirname, 'fixtures/formats'))
    expect(configs.byOwner.get('acme')?.labels).toEqual({ requested: 'go' })
    expect(configs.byRepo.get('acme/web')?.consumes).toEqual([
      { repo: 'acme/api', paths: [], via: 'http://api.example//v1' },
    ])
  })

  it('uses neither file of a config kept in two formats, and names both', () => {
    const configs = loadRepoConfigs(join(import.meta.dirname, 'fixtures/formats'))
    expect(configs.byOwner.has('other')).toBe(false)
    expect(configs.byRepo.has('acme/dup')).toBe(false)
    expect(configs.problems).toEqual([
      'other.json and other.jsonc: more than one file for the same config; none is used',
      'acme/dup.json and acme/dup.jsonc: more than one file for the same config; none is used',
    ])
  })

  it('holds nothing for a missing directory', () => {
    expect(loadRepoConfigs('/nowhere/configs')).toEqual({
      byRepo: new Map(),
      byOwner: new Map(),
      problems: [],
    })
  })
})

describe('configHome', () => {
  it('is code-reviewer under XDG_CONFIG_HOME or HOME/.config, and holds the repos directory', () => {
    expect(configHome({ XDG_CONFIG_HOME: '/x' })).toBe('/x/code-reviewer')
    expect(configHome({ HOME: '/h' })).toBe('/h/.config/code-reviewer')
    expect(machineConfigDir({ HOME: '/h' })).toBe('/h/.config/code-reviewer/repos')
  })
})

describe('machineConfigDir', () => {
  it('prefers CODE_REVIEWER_CONFIG_DIR, then XDG_CONFIG_HOME, then HOME/.config', () => {
    expect(machineConfigDir({ CODE_REVIEWER_CONFIG_DIR: '/c', XDG_CONFIG_HOME: '/x' })).toBe('/c')
    expect(machineConfigDir({ XDG_CONFIG_HOME: '/x', HOME: '/h' })).toBe('/x/code-reviewer/repos')
    expect(machineConfigDir({ HOME: '/h' })).toBe('/h/.config/code-reviewer/repos')
  })

  it('treats empty variables as unset and falls back to the home directory', () => {
    expect(
      machineConfigDir({ CODE_REVIEWER_CONFIG_DIR: '', XDG_CONFIG_HOME: '', HOME: '/h' }),
    ).toBe('/h/.config/code-reviewer/repos')
    expect(machineConfigDir({}).endsWith('/.config/code-reviewer/repos')).toBe(true)
  })
})
