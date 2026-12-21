import { describe, expect, it, vi } from 'vitest'

import { EFFORT } from '../../harness/types.mts'
import { ExecError, type Exec } from '../benchmark/exec.mts'
import { COVERAGE_PILLAR } from '../coverage.mts'
import { attemptPillar } from './pillar-attempts.mts'
import { pillarCapabilities } from './pillar-capabilities.mts'
import { parsePillarOutput } from './pillar-output.mts'
import { PILLAR_OUTPUT_SCHEMA } from './pillar-schema.mts'
import { reportIncomplete } from './incomplete.mts'

const attempt = (exec: Exec) =>
  attemptPillar({
    pillar: COVERAGE_PILLAR,
    model: 'sonnet',
    step: { keys: ['coverage'], fallback: 'medium' },
    request: {
      prompt: 'p',
      system: 's',
      label: 'Run',
      maxTurns: 1,
      schema: PILLAR_OUTPUT_SCHEMA,
      can: pillarCapabilities(COVERAGE_PILLAR),
      cwd: '/tree',
      timeoutMs: 1000,
      effort: EFFORT.full,
      addDirs: [],
    },
    models: undefined,
    exec,
    parse: (run) => parsePillarOutput(run, COVERAGE_PILLAR),
  })

const timeout = () => new ExecError('claude timed out', null, '', { killed: true })

describe('attemptPillar and timeouts', () => {
  it('records the timeout of a pillar that never answered', async () => {
    const { result } = await attempt(vi.fn<Exec>(async () => Promise.reject(timeout())))
    expect(result.error).toBeDefined()
    expect(result.timedOut).toHaveLength(1)
    expect(reportIncomplete([result]).incomplete?.reasons).toMatchObject([
      { pillar: COVERAGE_PILLAR, kind: 'timeout' },
    ])
  })

  it('records no timeout when a retry recovered', async () => {
    const exec = vi
      .fn<Exec>()
      .mockRejectedValueOnce(timeout())
      .mockResolvedValueOnce(
        JSON.stringify({ type: 'result', num_turns: 1, structured_output: { findings: [] } }),
      )
    const { result } = await attempt(exec)
    expect(result.error).toBeUndefined()
    expect(result).not.toHaveProperty('timedOut')
    expect(reportIncomplete([result])).toEqual({})
  })

  it('records no timeout for a pillar that failed for another reason', async () => {
    const { result } = await attempt(vi.fn<Exec>(async () => 'not json'))
    expect(result).not.toHaveProperty('timedOut')
    expect(result.noAnswer).toHaveLength(1)
    expect(reportIncomplete([result]).incomplete?.reasons).toMatchObject([{ kind: 'no-answer' }])
  })
})
