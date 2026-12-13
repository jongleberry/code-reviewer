import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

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

const domains = ['docs.example.org']
const steps = [
  ...[...DISPATCHED_PILLARS, GUARD_PILLAR, FOCUS_PILLAR, COVERAGE_PILLAR].map((step) => ({
    step,
    can: pillarCapabilities(step, true, domains),
    schema: step === FOCUS_PILLAR ? FOCUS_OUTPUT_SCHEMA : PILLAR_OUTPUT_SCHEMA,
  })),
  { step: 'evidence', can: evidenceCapabilities(['pnpm test']), schema: EVIDENCE_OUTPUT_SCHEMA },
  { step: 'verifier', can: verifierCapabilities(domains), schema: REVIEW_VERIFIER_SCHEMA },
]

// These adapters cannot restrict commands to git log/show or configured evidence prefixes.
const refusals = new Map([
  ['grok/history', 'shell prefixes'],
  ['grok/evidence', 'shell prefixes'],
  ['codex/history', 'shell prefixes'],
  ['agy/history', 'shell prefixes'],
  ['codex/evidence', 'shell prefixes'],
  ['agy/evidence', 'shell prefixes'],
])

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
        expect(after(args, '-s')).toBe('read-only')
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
      expect(tools).toContain('Read')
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
        can,
        schema,
        maxTurns: 4,
        transcript: true,
        referenceDomains: domains,
        prompt: can.web.length ? 'Review with references' : 'Review',
        offlinePrompt: () => 'Review',
      },
      [{ harness, model: 'review-model', readsOutsideCheckout: true }],
      exec,
    )
    const reason = refusals.get(`${harness}/${step}`)
    if (reason) {
      await expect(run).rejects.toMatchObject({
        cause: expect.any(HarnessRefusal),
        message: expect.stringContaining(reason),
      })
      expect(exec).not.toHaveBeenCalled()
      return
    }
    const result = await run
    expect(exec).toHaveBeenCalledTimes(1)
    const offline =
      ['codex', 'grok'].includes(harness) && ['correctness', 'security', 'verifier'].includes(step)
    expect(result.ran.webOmitted).toBe(offline ? true : undefined)
    if (step === 'correctness')
      expect(parsePillarOutput(result, step).findings).toEqual([{ ...finding, pillar: step }])
  })
})
