import { describe, expect, it, vi } from 'vitest'

import { measuredRun, type Measured } from './results-write.mts'

const row = (caseId: string, extra: Partial<Measured> = {}): Measured => ({
  caseId,
  model: 'sonnet',
  arm: 'with-skills',
  counts: { attempts: 1, passed: 1, total: 2 },
  ...extra,
})

describe('measuredRun', () => {
  it('takes model, arm and judge from the rows and keeps their counts', () => {
    const log = vi.fn()
    expect(
      measuredRun(
        'step',
        'arm',
        [row('a', { judge: 'opus' }), row('b', { judge: 'opus' })],
        'o',
        log,
      ),
    ).toEqual({
      step: 'step',
      arm: 'with-skills',
      out: 'o',
      model: 'sonnet',
      judge: 'opus',
      rows: [
        { caseId: 'a', attempts: 1, passed: 1, total: 2 },
        { caseId: 'b', attempts: 1, passed: 1, total: 2 },
      ],
    })
    expect(log).not.toHaveBeenCalled()
  })

  it('records nothing for no rows, silently', () => {
    const log = vi.fn()
    expect(measuredRun('step', 'arm', [], 'o', log)).toBeUndefined()
    expect(log).not.toHaveBeenCalled()
  })

  it('skips rows judged by different models', () => {
    const log = vi.fn()
    const rows = [row('a', { judge: 'opus' }), row('b', { judge: 'sonnet' })]
    expect(measuredRun('step', 'arm', rows, 'o', log)).toBeUndefined()
    expect(log).toHaveBeenCalledWith('record: skipped step, the saved results mix judges')
  })

  it('skips a run when any row records an experiment flag, naming it', () => {
    const log = vi.fn()
    const rows = [row('a', { flags: { mode: false } }), row('b', { flags: { mode: true } })]
    expect(measuredRun('step', 'arm', rows, 'o', log)).toBeUndefined()
    expect(log).toHaveBeenCalledWith(
      'record: skipped step, an experiment (mode) that is not comparable',
    )
  })

  it('skips rows that do not record a model', () => {
    const log = vi.fn()
    expect(measuredRun('step', 'arm', [row('a', { model: undefined })], 'o', log)).toBeUndefined()
    expect(log).toHaveBeenCalledWith('record: skipped step, the saved results do not record model')
  })
})
