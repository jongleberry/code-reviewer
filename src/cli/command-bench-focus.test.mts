import { describe, expect, it, vi } from 'vitest'

import { runReviewCommand, type ReviewDeps } from './command.mts'

describe('runReviewCommand bench-focus', () => {
  it('forwards its arguments without parsing them', async () => {
    const runFocusBench = vi.fn(async () => 4)
    const deps = { runFocusBench } as unknown as ReviewDeps
    await expect(runReviewCommand(['bench-focus', '--out', 'o'], deps)).resolves.toBe(4)
    expect(runFocusBench).toHaveBeenCalledWith(['--out', 'o'])
  })
})

describe('runReviewCommand bench-replies', () => {
  it('forwards its arguments without parsing them', async () => {
    const runRepliesBenchCli = vi.fn(async () => 3)
    vi.doMock('../review/benchmark/replies-cli.mts', () => ({ runRepliesBenchCli }))
    await expect(runReviewCommand(['bench-replies', '--out', 'o'], {} as ReviewDeps)).resolves.toBe(
      3,
    )
    expect(runRepliesBenchCli).toHaveBeenCalledWith(['--out', 'o'])
    vi.doUnmock('../review/benchmark/replies-cli.mts')
  })
})

describe('runReviewCommand bench-learnings', () => {
  it('forwards its arguments without parsing them', async () => {
    const runLearningsBenchCli = vi.fn(async () => 5)
    vi.doMock('../review/benchmark/learnings-cli.mts', () => ({ runLearningsBenchCli }))
    await expect(
      runReviewCommand(['bench-learnings', '--out', 'o'], {} as ReviewDeps),
    ).resolves.toBe(5)
    expect(runLearningsBenchCli).toHaveBeenCalledWith(['--out', 'o'])
    vi.doUnmock('../review/benchmark/learnings-cli.mts')
  })
})

describe('runReviewCommand bench-results', () => {
  it('forwards its arguments without parsing them', async () => {
    const runResultsCli = vi.fn(async () => 6)
    vi.doMock('../review/benchmark/results-cli.mts', () => ({ runResultsCli }))
    await expect(
      runReviewCommand(['bench-results', '--results', 'r.json'], {} as ReviewDeps),
    ).resolves.toBe(6)
    expect(runResultsCli).toHaveBeenCalledWith(['--results', 'r.json'])
    vi.doUnmock('../review/benchmark/results-cli.mts')
  })
})
