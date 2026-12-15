import { describe, expect, it } from 'vitest'

import { ExecError, StallError, type Exec } from '../review/benchmark/exec.mts'
import {
  StepFailure,
  describeStepFailure,
  realRuntime,
  runFixedModel,
  runStep,
  type StepRuntime,
} from './runner.mts'
import { NO_TOOLS, READ_ONLY } from './types.mts'

const REQUEST = { prompt: 'P', label: 'Step', maxTurns: 2, schema: {}, can: READ_ONLY }
const OK = JSON.stringify({ type: 'result', structured_output: { ok: true } })

const apiError = (status: number) =>
  new ExecError(
    `claude exited with 1`,
    1,
    JSON.stringify({ type: 'result', is_error: true, api_error_status: status }),
    undefined,
  )

/** An exec that fails per model with the queued errors, then succeeds; it records each model it saw. */
function fakeExec(failures: Record<string, Error[]>) {
  const seen: string[] = []
  const exec: Exec = async (_command, args) => {
    const model = args[args.indexOf('--model') + 1] as string
    seen.push(model)
    const next = failures[model]?.shift()
    if (next !== undefined) throw next
    return OK
  }
  return { exec, seen }
}

/** A clock that moves only when a sleep says so. */
function fakeRuntime(maxWaitSeconds: number) {
  const sleeps: number[] = []
  let time = 1_000
  const runtime: StepRuntime = {
    maxWaitSeconds,
    sleep: async (ms) => {
      sleeps.push(ms)
      time += ms
    },
    now: () => time,
  }
  return { runtime, sleeps }
}

const A = { harness: 'claude', model: 'a' }
const B = { harness: 'claude', model: 'b' }

it.each([
  { can: NO_TOOLS, flag: 'toolsUnenforced' },
  { can: { ...READ_ONLY, web: ['docs.example.org'] }, flag: 'webOmitted' },
  {
    can: { ...READ_ONLY, shell: ['git log'], readOnlyShell: true },
    flag: 'shellPrefixesUnenforced',
  },
])('keeps $flag when the attempted model fails and the next one runs', async ({ can, flag }) => {
  const result = await runStep(
    { ...REQUEST, can, offlinePrompt: () => 'Offline' },
    [
      { harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true },
      { harness: 'claude', model: 'opus' },
    ],
    async (command) => {
      if (command === 'codex') throw new ExecError('crash', 1, '', null)
      return OK
    },
  )
  expect(result.ran).toEqual({
    harness: 'claude',
    model: 'opus',
    waitedMs: 0,
    skipped: [
      {
        harness: 'codex',
        model: 'gpt-x',
        failure: 'crash',
        why: can.files ? 'crash' : 'codex failed (crash, exit 1)',
        [flag]: true,
      },
    ],
  })
})

describe('runStep', () => {
  it.each([
    NO_TOOLS,
    { ...READ_ONLY, web: ['docs.example.org'], shell: ['git log'], readOnlyShell: true },
  ])('omits limitations when the last candidate refuses the step (files=$files)', async (can) => {
    const candidate = { harness: 'codex', model: 'gpt-x' }
    const { exec, seen } = fakeExec({})
    await expect(
      runStep({ ...REQUEST, can, offlinePrompt: () => 'Offline' }, [candidate], exec),
    ).rejects.toHaveProperty('ran', { ...candidate, waitedMs: 0 })
    expect(seen).toEqual([])
  })

  it('keeps the auth class without exposing a no-tools error or inventing an exit code', async () => {
    const candidate = {
      harness: 'codex',
      model: 'm',
      readsOutsideCheckout: true as const,
    }
    await expect(
      runStep({ ...REQUEST, can: NO_TOOLS }, [candidate], async () => {
        throw new Error('unauthorized: private detail')
      }),
    ).rejects.toMatchObject({ message: 'codex failed (auth)' })
  })

  it('runs the first candidate and records it with no wait', async () => {
    const { exec, seen } = fakeExec({})
    const { runtime, sleeps } = fakeRuntime(600)
    const run = await runStep(REQUEST, [A, B], exec, runtime)
    expect(run.ran).toEqual({ harness: 'claude', model: 'a', waitedMs: 0 })
    expect(run.structured).toEqual({ ok: true })
    expect(seen).toEqual(['a'])
    expect(sleeps).toEqual([])
  })

  it('retries a stall once per candidate even after spending the rate limit budget', async () => {
    const stall = new StallError('claude stalled', null, '', { killed: true })
    const { exec, seen } = fakeExec({ a: [stall, apiError(429), stall], b: [stall] })
    const { runtime, sleeps } = fakeRuntime(5)
    const run = await runStep(REQUEST, [A, B], exec, runtime)
    expect(seen).toEqual(['a', 'a', 'a', 'b', 'b'])
    expect(sleeps).toEqual([5000])
    expect(run.ran).toEqual({
      ...B,
      waitedMs: 5000,
      skipped: [{ ...A, failure: 'timeout', why: 'timeout' }],
    })
  })

  it('waits out a rate limit with a doubling, capped backoff and retries the same candidate', async () => {
    const limited = Array.from({ length: 6 }, () => apiError(429))
    const { exec, seen } = fakeExec({ a: limited })
    const { runtime, sleeps } = fakeRuntime(600)
    const run = await runStep(REQUEST, [A, B], exec, runtime)
    expect(sleeps).toEqual([5_000, 10_000, 20_000, 40_000, 60_000, 60_000])
    expect(seen).toEqual(Array(7).fill('a'))
    expect(run.ran).toEqual({ harness: 'claude', model: 'a', waitedMs: 195_000 })
  })

  it('treats overload like a rate limit', async () => {
    const { exec, seen } = fakeExec({ a: [apiError(529)] })
    const { runtime, sleeps } = fakeRuntime(600)
    await runStep(REQUEST, [A], exec, runtime)
    expect(sleeps).toEqual([5_000])
    expect(seen).toEqual(['a', 'a'])
  })

  it('moves to the next candidate once the wait budget is spent, keeping the time already waited', async () => {
    const { exec, seen } = fakeExec({ a: Array.from({ length: 9 }, () => apiError(429)) })
    const { runtime, sleeps } = fakeRuntime(20)
    const run = await runStep(REQUEST, [A, B], exec, runtime)
    expect(sleeps).toEqual([5_000, 10_000])
    expect(seen).toEqual(['a', 'a', 'a', 'b'])
    expect(run.ran).toEqual({
      harness: 'claude',
      model: 'b',
      waitedMs: 15_000,
      skipped: [{ harness: 'claude', model: 'a', why: 'rate limit wait budget spent' }],
    })
  })

  it('moves on at once with no budget at all', async () => {
    const { exec, seen } = fakeExec({ a: [apiError(429)] })
    const { runtime, sleeps } = fakeRuntime(0)
    const run = await runStep(REQUEST, [A, B], exec, runtime)
    expect(sleeps).toEqual([])
    expect(seen).toEqual(['a', 'b'])
    expect(run.ran.model).toBe('b')
  })

  it('fails like a failed step when every candidate is exhausted', async () => {
    const { exec } = fakeExec({ a: [apiError(429)], b: [apiError(529)] })
    const { runtime } = fakeRuntime(0)
    const failure = await runStep(REQUEST, [A, B], exec, runtime).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(StepFailure)
    expect((failure as StepFailure).ran).toEqual({
      harness: 'claude',
      model: 'b',
      waitedMs: 0,
      skipped: [{ harness: 'claude', model: 'a', why: 'rate limit wait budget spent' }],
      failure: 'overloaded',
    })
    expect((failure as StepFailure).message).toContain('claude exited with 1')
    expect((failure as StepFailure).cause).toBeInstanceOf(ExecError)
  })

  it('marks a crash that printed no result, and leaves a model-side failure unmarked', async () => {
    const crash = fakeExec({ a: [new ExecError('claude exited with 1', 1, '', undefined)] })
    const crashed = await runStep(REQUEST, [A], crash.exec, fakeRuntime(0).runtime).catch(
      (error: unknown) => error,
    )
    expect((crashed as StepFailure).ran.failure).toBe('crash')
    const answered = new ExecError(
      'claude exited with 1',
      1,
      JSON.stringify({ type: 'result', is_error: true, subtype: 'error_max_turns' }),
      undefined,
    )
    const turns = fakeExec({ a: [answered] })
    const limited = await runStep(REQUEST, [A], turns.exec, fakeRuntime(0).runtime).catch(
      (error: unknown) => error,
    )
    expect((limited as StepFailure).ran).toEqual({ harness: 'claude', model: 'a', waitedMs: 0 })
  })

  it('moves an auth failure to the next candidate without waiting', async () => {
    const { exec, seen } = fakeExec({ a: [apiError(401)] })
    const { runtime, sleeps } = fakeRuntime(600)
    const run = await runStep(REQUEST, [A, B], exec, runtime)
    expect(seen).toEqual(['a', 'b'])
    expect(sleeps).toEqual([])
    expect(run.ran.model).toBe('b')
    expect(run.ran.skipped).toEqual([{ harness: 'claude', model: 'a', why: 'auth' }])
  })

  it('records why each skipped candidate was passed over: a crash, then spent overload waits', async () => {
    const crash = new ExecError('claude exited with 1', 1, '', undefined)
    const { exec } = fakeExec({ a: [crash], b: [apiError(529)] })
    const run = await runStep(
      REQUEST,
      [A, B, { harness: 'claude', model: 'c' }],
      exec,
      fakeRuntime(0).runtime,
    )
    expect(run.ran.model).toBe('c')
    expect(run.ran.skipped).toEqual([
      { harness: 'claude', model: 'a', failure: 'crash', why: 'crash' },
      { harness: 'claude', model: 'b', why: 'overload wait budget spent' },
    ])
  })

  describe('a usage limit', () => {
    const RESET = 'Dec 4, 11pm (America/Los_Angeles)'
    const limited = () =>
      new ExecError(
        'claude exited with 1',
        1,
        JSON.stringify({
          type: 'result',
          is_error: true,
          api_error_status: 429,
          api_error: 'usage_limit_reached',
          result: `You've hit your weekly limit · resets ${RESET}`,
        }),
        undefined,
      )

    it('spends no wait and moves to the next candidate at once', async () => {
      const { exec, seen } = fakeExec({ a: [limited()] })
      const { runtime, sleeps } = fakeRuntime(600)
      const run = await runStep(REQUEST, [A, B], exec, runtime)
      expect(seen).toEqual(['a', 'b'])
      expect(sleeps).toEqual([])
      expect(run.ran).toEqual({
        harness: 'claude',
        model: 'b',
        waitedMs: 0,
        skipped: [{ harness: 'claude', model: 'a', why: 'usage limit', usageLimit: true }],
      })
    })

    it('fails with one plain line and the reset on the last candidate, without waiting', async () => {
      const { exec, seen } = fakeExec({ a: [limited()] })
      const { runtime, sleeps } = fakeRuntime(600)
      const failure = await runStep(REQUEST, [A], exec, runtime).catch((error: unknown) => error)
      expect(failure).toBeInstanceOf(StepFailure)
      expect((failure as StepFailure).message).toBe(`claude usage limit reached; resets ${RESET}`)
      expect((failure as StepFailure).ran).toMatchObject({
        failure: 'usage_limit',
        usageLimit: { resetText: RESET, resetsAt: expect.stringMatching(/T\d\d:00:00\.000Z$/u) },
      })
      expect(seen).toEqual(['a'])
      expect(sleeps).toEqual([])
    })
  })

  it('fails an auth failure on the last candidate', async () => {
    const { exec } = fakeExec({ a: [apiError(401)] })
    await expect(runStep(REQUEST, [A], exec, fakeRuntime(600).runtime)).rejects.toBeInstanceOf(
      StepFailure,
    )
  })

  it('never retries or falls back on a failure it does not recognize', async () => {
    const { exec, seen } = fakeExec({
      a: [apiError(500)],
      b: [],
    })
    const { runtime, sleeps } = fakeRuntime(600)
    const failure = await runStep(REQUEST, [A, B], exec, runtime).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(StepFailure)
    expect(seen).toEqual(['a'])
    expect(sleeps).toEqual([])
  })

  it.each([
    ['a crash that printed no result', new ExecError('claude exited with 1', 1, '', undefined)],
    ['a timeout', new ExecError('claude timed out', null, '', { killed: true })],
    ['a rejected flag', new ExecError('error: unknown option --x', 2, '', undefined)],
    ['output that is not a result', new Error('no JSON')],
  ])('moves %s to the next candidate', async (_what, error) => {
    const { exec, seen } = fakeExec({ a: [error] })
    const { runtime, sleeps } = fakeRuntime(600)
    const run = await runStep(REQUEST, [A, B], exec, runtime)
    expect(seen).toEqual(['a', 'b'])
    expect(sleeps).toEqual([])
    expect(run.ran.model).toBe('b')
  })

  it('fails a harness failure on the last candidate, naming its kind', async () => {
    const { exec } = fakeExec({ a: [new ExecError('claude exited with 1', 1, '', undefined)] })
    const failure = await runStep(REQUEST, [A], exec, fakeRuntime(0).runtime).catch(
      (error: unknown) => error,
    )
    expect((failure as StepFailure).ran.failure).toBe('crash')
  })

  it('carries what a failed run still reported', async () => {
    const usage = { type: 'result', is_error: true, api_error_status: 500, total_cost_usd: 0.5 }
    const { exec } = fakeExec({
      a: [new ExecError('claude exited with 1', 1, JSON.stringify(usage), undefined)],
    })
    const failure = (await runStep(REQUEST, [A], exec, fakeRuntime(0).runtime).catch(
      (error: unknown) => error,
    )) as StepFailure
    expect(failure.usage?.costUsd).toBe(0.5)
  })

  describe('usage of attempts that did not answer', () => {
    const costly = (status: number, cost: number) =>
      new ExecError(
        'claude exited with 1',
        1,
        JSON.stringify({
          type: 'result',
          is_error: true,
          api_error_status: status,
          total_cost_usd: cost,
        }),
        undefined,
      )

    it('adds it to the answer after a retry, and keeps the last call apart', async () => {
      const { exec } = fakeExec({ a: [costly(429, 0.5)] })
      const run = await runStep(REQUEST, [A], exec, fakeRuntime(600).runtime)
      expect(run.usage.costUsd).toBe(0.5)
      expect(run.failedUsage?.costUsd).toBe(0.5)
      expect(run.reportedUsage?.costUsd).toBeNull()
    })

    it('adds it to the answer of the next candidate, and to the failure when none answers', async () => {
      const { exec } = fakeExec({ a: [costly(429, 0.5)] })
      const run = await runStep(REQUEST, [A, B], exec, fakeRuntime(0).runtime)
      expect(run.usage.costUsd).toBe(0.5)
      const failing = fakeExec({ a: [costly(429, 0.5)], b: [costly(500, 1)] })
      const failure = (await runStep(REQUEST, [A, B], failing.exec, fakeRuntime(0).runtime).catch(
        (error: unknown) => error,
      )) as StepFailure
      expect(failure.usage?.costUsd).toBe(1.5)
    })
  })

  it('refuses a step with no candidate', async () => {
    const { exec } = fakeExec({})
    await expect(runStep(REQUEST, [], exec, fakeRuntime(0).runtime)).rejects.toThrow(
      'at least one model candidate',
    )
  })
})

describe('a system prompt', () => {
  const echo = () => {
    const sent: string[][] = []
    const exec: Exec = async (_command, args) => {
      sent.push(args)
      return OK
    }
    return { exec, sent }
  }

  it('goes to claude as an appended system prompt, apart from the prompt', async () => {
    const { exec, sent } = echo()
    await runStep({ ...REQUEST, system: 'SYS' }, [A], exec, fakeRuntime(0).runtime)
    expect(sent[0]?.[1]).toBe('P')
    expect(sent[0]?.[sent[0].indexOf('--append-system-prompt') + 1]).toBe('SYS')
  })

  it('goes ahead of the prompt for an adapter that takes no system prompt', async () => {
    const { exec, sent } = echo()
    // The codex output is not the fake's JSON, so the step fails; what it was sent is what matters.
    await runStep(
      { ...REQUEST, system: 'SYS', cwd: '/snap' },
      [{ harness: 'codex', model: 'm', readsOutsideCheckout: true }],
      exec,
      fakeRuntime(0).runtime,
    ).catch(() => undefined)
    expect(sent[0]?.join('\n')).toContain('SYS\n\nP')
    expect(sent[0]).not.toContain('--append-system-prompt')
  })
})

describe('runFixedModel', () => {
  it('runs the request on its own model with claude', async () => {
    const { exec, seen } = fakeExec({})
    const run = await runFixedModel({ ...REQUEST, model: 'opus' }, exec)
    expect(seen).toEqual(['opus'])
    expect(run.structured).toEqual({ ok: true })
  })
})

describe('describeStepFailure', () => {
  it('describes a step failure by its own record', () => {
    const ran = { harness: 'claude', model: 'a', waitedMs: 3 }
    expect(describeStepFailure(new StepFailure('m', null, ran, undefined))).toEqual({
      message: 'm',
      usage: null,
      ran,
    })
  })

  it('describes any other error as claude does', () => {
    expect(describeStepFailure(new Error('boom'))).toEqual({ message: 'boom', usage: null })
  })
})

describe('realRuntime', () => {
  it('sleeps for real and reads the real clock', async () => {
    const runtime = realRuntime(7)
    expect(runtime.maxWaitSeconds).toBe(7)
    const before = runtime.now()
    await runtime.sleep(1)
    expect(runtime.now()).toBeGreaterThanOrEqual(before)
  })
})
