import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { reviewCommand } from '../cli/command-review.mts'
import { HeadMovedError } from '../review/head-moved.mts'
import { HEAD, type FakeOptions } from './fake-deps.mts'
import { PULL, runWith, setup as makeFake, type Review } from './harness.mts'

let root: string
let stdout: string[]

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-check-'))
  mkdirSync(join(root, 'tmp'))
  stdout = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout.push(String(chunk))
    return true
  })
  vi.mocked(reviewCommand).mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

/** A configured check run on a fake whose `gh` finds no earlier run, so each write is a POST. */
function setup(options: Partial<FakeOptions> = {}, review: Review = {}) {
  const fake = makeFake(
    root,
    { ownerConfig: { checkRun: { name: 'Code review' } }, ...options },
    review,
  )
  const gh = vi.fn(async (_args: readonly string[]) => 'https://example.test/check\n')
  fake.deps.runner.mockReturnValue(gh)
  return { fake, gh }
}

const writes = (gh: { mock: { calls: unknown[][] } }) =>
  gh.mock.calls.map(([args]) => args as string[]).filter((args) => args.includes('--method'))

describe('run writes the check run', () => {
  it('completes a posted review with its URL on the claimed head', async () => {
    const { fake, gh } = setup()
    await runWith(fake, stdout, PULL)
    const [done] = writes(gh)
    expect(done).toContain(`head_sha=${HEAD}`)
    expect(done).toContain('conclusion=success')
    expect(done).toContain('details_url=https://github.example/review/1')
    expect(vi.mocked(reviewCommand).mock.calls[0]?.[0]).toMatchObject({ headSha: HEAD })
  })

  it('completes a held review as action_required with the hold reasons', async () => {
    const { fake, gh } = setup()
    await runWith(fake, stdout, { ...PULL, post: 'hold' })
    const [held] = writes(gh)
    expect(held).toContain('conclusion=action_required')
    expect(held).toContain('details_url=https://github.com/acme/widgets/pull/4')
    expect(held).toContain('output[title]=Held for a person: post-hold: --post hold')
    expect(gh.mock.calls.map(([args]) => (args as string[])[1])).toContain(
      `repos/acme/widgets/commits/${HEAD}/check-runs?check_name=Code%20review&per_page=100`,
    )
  })

  it('cancels with the reason when the post fails', async () => {
    const { fake, gh } = setup({ postFails: true })
    await runWith(fake, stdout, PULL)
    const [cancelled] = writes(gh)
    expect(cancelled).toContain('conclusion=cancelled')
    expect(cancelled).toContain('output[summary]=GitHub is down')
    expect(cancelled).toContain(`head_sha=${HEAD}`)
  })

  it('cancels the check run of a head it moves on from, then completes the new one', async () => {
    const { fake, gh } = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      vi.mocked(fake.io.headSha).mockResolvedValue('b'.repeat(40))
      throw new HeadMovedError('b'.repeat(40), HEAD)
    })
    await runWith(fake, stdout, PULL)
    const [moved, done] = writes(gh)
    expect(moved).toContain('conclusion=cancelled')
    expect(moved).toContain(
      'output[summary]=The head moved; the new head is reviewed on its own check run.',
    )
    expect(done).toContain('conclusion=success')
  })

  it('writes nothing when the head is already reviewed or the claim was lost', async () => {
    const lost = setup({}, { claimed: false })
    await runWith(lost.fake, stdout, PULL)
    expect(lost.gh).not.toHaveBeenCalled()
  })

  it('still posts when the check run cannot be completed, and sends the person the post command', async () => {
    const { fake, gh } = setup()
    gh.mockRejectedValue(new Error('403'))
    const { code, lines } = await runWith(fake, stdout, PULL)
    expect(code).toBe(0)
    expect(lines[0]).toMatchObject({
      outcome: 'posted',
      postCommand: expect.stringContaining('code-reviewer post'),
    })
    // The check is what `status` and `claim` read, so the failure must not vanish.
    expect(lines[0]?.attention).toEqual([
      'the review is posted, but its check run was not completed: 403',
    ])
  })

  it('reports an earlier question thread that could not be resolved', async () => {
    const { fake } = setup({ reviews: ['earlier'] })
    fake.deps.createAnswerIo.mockReturnValue({
      conversation: async () => {
        throw new Error('read denied')
      },
    } as never)
    const { lines } = await runWith(fake, stdout, PULL)
    expect(lines[0]?.attention).toContain('earlier question threads were not resolved: read denied')
    expect(lines[0]?.problems).toContain('earlier question threads were not resolved: read denied')
  })

  it('names a check run that could not be completed when a review is held', async () => {
    const { fake, gh } = setup()
    gh.mockRejectedValue(new Error('403'))
    const { lines } = await runWith(fake, stdout, { ...PULL, post: 'hold' })
    expect(lines[0]).toMatchObject({ outcome: 'held' })
    expect(lines[0]?.attention).toEqual(
      expect.arrayContaining([
        'the labels were released, but the check run was not completed: 403',
      ]),
    )
  })
})
