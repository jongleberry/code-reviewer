import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ExecError } from '../review/benchmark/exec.mts'
import { harness } from './codex.mts'

describe('codex describeFailure', () => {
  it('keeps the error event a failed run printed', () => {
    const error = new ExecError(
      'codex exited with 1\nboom',
      1,
      readFileSync(new URL('./fixtures/codex-error.jsonl', import.meta.url), 'utf8'),
      null,
    )
    expect(harness.describeFailure(error)).toStrictEqual({
      message: 'codex exited with 1: You have hit your usage limit.',
      usage: null,
    })
  })

  it('reads a turn.failed event when no error event came first', () => {
    const stdout = '{"type":"turn.failed","error":{"message":"bad"}}'
    const error = new ExecError('codex exited with 1', 1, stdout, null)
    expect(harness.describeFailure(error).message).toBe('codex exited with 1: bad')
  })

  it.each([
    '',
    '{"type":"error"}',
    '{"type":"turn.failed","error":5}',
    '{"type":"turn.failed","error":{}}',
  ])('keeps the exec message for stdout %j', (stdout) => {
    const error = new ExecError('codex exited with 1', 1, stdout, null)
    expect(harness.describeFailure(error)).toStrictEqual({
      message: 'codex exited with 1',
      usage: null,
    })
  })

  it('reports other errors by message', () => {
    expect(harness.describeFailure(new Error('x'))).toStrictEqual({ message: 'x', usage: null })
    expect(harness.describeFailure('y')).toStrictEqual({ message: 'y', usage: null })
  })
})
