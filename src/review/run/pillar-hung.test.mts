import { writeFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { after, fixture } from '../../harness/codex-fake-io.mts'
import { EFFORT, type Candidate } from '../../harness/types.mts'
import type { Exec } from '../benchmark/exec.mts'
import { COVERAGE_PILLAR } from '../coverage.mts'
import { DEFAULT_MODEL_PLAN } from '../models.mts'
import { reportIncomplete } from './incomplete.mts'
import { attemptPillar } from './pillar-attempts.mts'
import { pillarCapabilities } from './pillar-capabilities.mts'
import { parsePillarOutput } from './pillar-output.mts'
import { PILLAR_OUTPUT_SCHEMA } from './pillar-schema.mts'

const codex: Candidate = { harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true }
const claude: Candidate = { harness: 'claude', model: 'sonnet' }

/** Six commands started and none completed, then the answer the model gave anyway. */
const HUNG = [
  ...[1, 2, 3, 4, 5, 6].map((id) =>
    JSON.stringify({ type: 'item.started', item: { id, type: 'command_execution' } }),
  ),
  fixture('codex-ok.jsonl'),
].join('\n')

const CLAUDE_ANSWER = JSON.stringify({
  type: 'result',
  num_turns: 1,
  structured_output: { findings: [] },
})

/** A fake of both CLIs: each Codex run prints the next of `streams`, repeating the last. */
function fake(streams: string[], claudeAnswer = CLAUDE_ANSWER) {
  return vi.fn<Exec>(async (command, args) => {
    if (command === 'claude') return claudeAnswer
    if (!args.includes('-o')) return ''
    writeFileSync(after(args, '-o'), JSON.stringify({ findings: [], friction: [] }))
    return (streams.length > 1 ? streams.shift() : streams[0]) as string
  })
}

const attempt = (exec: Exec, candidates: Candidate[]) =>
  attemptPillar({
    pillar: COVERAGE_PILLAR,
    model: 'sonnet',
    step: { keys: ['coverage'], fallback: 'medium' },
    request: {
      prompt: 'p',
      env: { PATH: '/usr/bin:/bin' },
      label: 'Run',
      maxTurns: 1,
      schema: PILLAR_OUTPUT_SCHEMA,
      can: pillarCapabilities(COVERAGE_PILLAR),
      effort: EFFORT.full,
    },
    models: { plan: { ...DEFAULT_MODEL_PLAN, steps: { coverage: candidates } } },
    exec,
    parse: (run) => parsePillarOutput(run, COVERAGE_PILLAR),
  })

const DETAIL = 'Run failed: 6 of 6 shell commands never completed or were interrupted.'

describe('a pillar whose commands hung', () => {
  it('falls back to the next candidate', async () => {
    const { result } = await attempt(fake([HUNG]), [codex, claude])

    expect(result.error).toBeUndefined()
    expect(result.ran).toMatchObject({ harness: 'claude', skipped: [{ failure: 'timeout' }] })
    expect(reportIncomplete([result])).toEqual({})
  })

  it('retries the only candidate, and is complete when the retry runs its commands', async () => {
    const { result } = await attempt(fake([HUNG, fixture('codex-ok.jsonl')]), [codex])

    expect(result.error).toBeUndefined()
    expect(result.failedAttempts).toMatchObject([{ error: DETAIL, usage: { turns: 1 } }])
    expect(result).not.toHaveProperty('timedOut')
  })

  it('is cut off when both attempts hang', async () => {
    const { result } = await attempt(fake([HUNG]), [codex])

    expect(result.failedAttempts).toHaveLength(2)
    expect(result.ran).toMatchObject({ failure: 'timeout', hungCommands: DETAIL })
    expect(reportIncomplete([result]).incomplete?.reasons).toEqual([
      { pillar: COVERAGE_PILLAR, kind: 'timeout', detail: DETAIL },
    ])
  })

  it('is cut off when the fallback then fails another way', async () => {
    const { result } = await attempt(fake([HUNG], 'not json'), [codex, claude])

    expect(result.ran?.failure).not.toBe('timeout')
    expect(result.timedOut).toEqual([DETAIL])
  })
})
