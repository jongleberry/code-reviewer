import { candidatesFor, resolveModelPlan } from '../models.mts'
import { renderRan } from './report-models.mts'
import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { NO_TOOLS } from '../../harness/types.mts'
import { HARNESS_NAMES } from '../../harness/registry.mts'
import { HarnessRefusal } from '../../harness/refusal.mts'
import { runStep } from '../../harness/runner.mts'
import { COVERAGE_PILLAR } from '../coverage.mts'
import { FOCUS_PILLAR } from '../focus.mts'
import { GUARD_PILLAR } from '../guard.mts'
import { DISPATCHED_PILLARS } from '../pillar-name.mts'
import {
  evidenceCapabilities,
  pillarCapabilities,
  verifierCapabilities,
} from './pillar-capabilities.mts'
import { parsePillarOutput } from './pillar-output.mts'
import { PILLAR_OUTPUT_SCHEMA } from './pillar-schema.mts'
import { EVIDENCE_OUTPUT_SCHEMA } from './evidence-schema.mts'
import { FOCUS_OUTPUT_SCHEMA } from './focus-prompt.mts'
import { REVIEW_VERIFIER_SCHEMA } from './verify-schema.mts'
import { SKILL_SELECTION_SCHEMA } from './select-prompt.mts'
import { LEARNINGS_SCHEMA } from './learnings-read.mts'
import { REPLIES_SCHEMA } from '../replies/judge.mts'

const domains = ['docs.example.org']
const steps = [
  ...[...DISPATCHED_PILLARS, GUARD_PILLAR, FOCUS_PILLAR, COVERAGE_PILLAR].map((step) => ({
    step,
    can: pillarCapabilities(step, true, domains),
    schema: step === FOCUS_PILLAR ? FOCUS_OUTPUT_SCHEMA : PILLAR_OUTPUT_SCHEMA,
  })),
  { step: 'selection', can: NO_TOOLS, schema: SKILL_SELECTION_SCHEMA },
  { step: 'learnings', can: NO_TOOLS, schema: LEARNINGS_SCHEMA },
  { step: 'replies', can: NO_TOOLS, schema: REPLIES_SCHEMA },
  { step: 'evidence', can: evidenceCapabilities(['git diff'], {}), schema: EVIDENCE_OUTPUT_SCHEMA },
  { step: 'verifier', can: verifierCapabilities(domains), schema: REVIEW_VERIFIER_SCHEMA },
]

const finding = {
  severity: 'high',
  title: 'Lost update',
  body: 'A stale write overwrites the new value.',
  path: 'store.ts',
  line: 12,
  side: 'RIGHT',
}
const fixture = (name: string) =>
  readFileSync(new URL(`../../harness/fixtures/${name}`, import.meta.url), 'utf8')
const after = (args: string[], flag: string) => {
  expect(args).toContain(flag)
  return args[args.indexOf(flag) + 1] ?? ''
}

describe.each(HARNESS_NAMES)('%s review capabilities', (harness) => {
  it.each(steps)('$step', async ({ step, can, schema }) => {
    const structured = { findings: [finding] }
    const exec = vi.fn(async (command: string, args: string[]) => {
      expect(command).toBe(harness)
      if (command === 'codex') {
        expect(args).toContain('default_permissions="reviewer"')
        expect(args).toContain('web_search="disabled"')
        expect(args.at(-1)).toBe('Review')
        const strict = JSON.parse(readFileSync(after(args, '--output-schema'), 'utf8'))
        if (schema === PILLAR_OUTPUT_SCHEMA)
          expect(strict.properties.findings.items.required).toContain('fix')
        writeFileSync(
          after(args, '-o'),
          JSON.stringify({
            findings: [
              {
                ...finding,
                startLine: null,
                fix: null,
                suggestion: null,
                prevent: null,
                preExisting: null,
              },
            ],
            friction: null,
          }),
        )
        return fixture('codex-ok.jsonl')
      }
      expect(JSON.parse(after(args, '--json-schema'))).toEqual(schema)
      if (command === 'grok') {
        expect(after(args, '--tools')).toBe(can.files ? 'read_file,list_dir,grep' : '')
        expect(args).toContain('--disable-web-search')
        return JSON.stringify({ structuredOutput: structured })
      }
      if (command === 'agy') {
        expect(args).toContain('--sandbox')
        expect(JSON.parse(after(args, '--settings'))).toEqual({
          permissions: { allow: ['read_url(docs.example.org)'] },
        })
        return JSON.stringify({
          ...JSON.parse(fixture('agy-synthetic-ok.json')),
          result: ['```json', JSON.stringify(structured), '```'].join('\n'),
        })
      }
      const tools = after(args, '--tools').split(',')
      expect(tools.includes('Read')).toBe(can.files)
      expect(tools.includes('Skill')).toBe(can.skills)
      for (const prefix of can.shell)
        expect(after(args, '--allowedTools')).toContain(`Bash(${prefix}:*)`)
      if (can.web.length)
        expect(after(args, '--allowedTools')).toContain('WebFetch(domain:docs.example.org)')
      return JSON.stringify({ type: 'result', structured_output: structured })
    })
    const run = runStep(
      {
        label: step,
        cwd: '/snap',
        ...(step === 'history'
          ? { analysis: { commands: ['graph dependents'], section: 'Optional analysis' } }
          : {}),
        can,
        schema,
        maxTurns: 4,
        transcript: true,
        referenceDomains: domains,
        prompt: can.web.length ? 'Review with references' : 'Review',
        offlinePrompt: () => 'Review',
      },
      [{ harness, model: 'review-model', readsOutsideCheckout: true, noToolsShell: true }],
      exec,
    )
    const result = await run
    expect(exec).toHaveBeenCalledTimes(1)
    const offline =
      ['codex', 'grok'].includes(harness) && ['correctness', 'security', 'verifier'].includes(step)
    const sandboxed = harness !== 'claude' && ['history', 'evidence'].includes(step)
    expect(result.ran.shellPrefixesUnenforced).toBe(sandboxed ? true : undefined)
    expect(result.ran.toolsUnenforced).toBe(harness !== 'claude' && !can.files ? true : undefined)
    const [, table] = renderRan([{ step, ...result.ran }])
    if (sandboxed) expect(table).toContain('Shell prefixes unenforced')
    if (harness !== 'claude' && !can.files)
      expect(table).toContain('No-tools restriction unenforced')
    if (offline) expect(table).toContain('Web references omitted')
    expect(result.ran.readsConfined).toBe(harness === 'codex' ? true : undefined)
    expect(result.ran.webOmitted).toBe(offline ? true : undefined)
    if (step === 'correctness')
      expect(parsePillarOutput(result, step).findings).toEqual([{ ...finding, pillar: step }])
  })
})

it('omits plain web hosts on Grok even without an offline prompt', async () => {
  const exec = vi.fn(async () => JSON.stringify({ structuredOutput: { findings: [] } }))
  const { ran } = await runStep(
    {
      label: 'verifier',
      prompt: 'Review',
      can: verifierCapabilities(domains),
      schema: REVIEW_VERIFIER_SCHEMA,
      maxTurns: 4,
    },
    [{ harness: 'grok', model: 'm' }],
    exec,
  )
  expect(exec).toHaveBeenCalledWith(
    'grok',
    expect.arrayContaining(['--disable-web-search']),
    expect.anything(),
  )
  expect(ran.webOmitted).toBe(true)
})

it.each(['agy', 'grok'])('refuses unsafe web hosts on %s before execution', async (harness) => {
  const exec = vi.fn()
  await expect(
    runStep(
      {
        label: 'verifier',
        offlinePrompt: () => 'Offline',
        prompt: 'Review',
        can: verifierCapabilities(['*.example.org']),
        schema: REVIEW_VERIFIER_SCHEMA,
        maxTurns: 4,
      },
      [{ harness, model: 'm', readsOutsideCheckout: true }],
      exec,
    ),
  ).rejects.toMatchObject({
    cause: expect.any(HarnessRefusal),
  })
  expect(exec).not.toHaveBeenCalled()
})

it('uses Codex for a pillar but skips its shell for selection on the same tier', async () => {
  const plan = resolveModelPlan({
    tiers: {
      medium: [
        { harness: 'codex', model: 'm', readsOutsideCheckout: true },
        { harness: 'claude', model: 'sonnet' },
      ],
    },
    steps: { select: 'medium' },
  })
  const commands: string[] = []
  const run = (step: 'pillars' | 'select') =>
    runStep(
      {
        label: step,
        cwd: '/snap',
        prompt: 'Review',
        maxTurns: 4,
        can: step === 'select' ? NO_TOOLS : pillarCapabilities('design'),
        schema: step === 'select' ? SKILL_SELECTION_SCHEMA : PILLAR_OUTPUT_SCHEMA,
      },
      candidatesFor(plan, [step], step === 'select' ? 'small' : 'medium'),
      async (command, args) => {
        commands.push(command)
        if (command === 'codex') {
          writeFileSync(after(args, '-o'), JSON.stringify({ findings: [], friction: null }))
          return fixture('codex-ok.jsonl')
        }
        return JSON.stringify({ type: 'result', structured_output: { skills: [] } })
      },
    )
  expect((await run('pillars')).ran.harness).toBe('codex')
  const { ran } = await run('select')
  expect(commands).toEqual(['codex', 'claude'])
  expect(ran.harness).toBe('claude')
  expect(renderRan([{ step: 'selection', ...ran }])[2]).toContain(
    'skipped codex m: refused (codex requires noToolsShell',
  )
})
