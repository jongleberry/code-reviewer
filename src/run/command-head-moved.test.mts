import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { reviewCommand } from '../cli/command-review.mts'
import { claimReview, DEFAULT_LABELS } from '../review/index.mts'
import { HeadMovedError } from '../review/head-moved.mts'
import { recordReview } from '../tracker/record.mts'
import { CEILING_REACHED } from '../review/step-watch.mts'
import { takeRequeue } from '../review/requeue-record.mts'
import { APP, HEAD, marker } from './fake-deps.mts'
import { PULL, runWith, setup as makeFake, type Fake } from './harness.mts'
import type { RunLine } from './output.mts'

let root: string
let stdout: string[]

const setup = () => makeFake(root, {}, {})

async function run(fake: Fake): Promise<{ code: number; line: RunLine }> {
  const { code, lines } = await runWith(fake, stdout, PULL)
  expect(lines).toHaveLength(1)
  return { code, line: lines[0] as RunLine }
}

const PULL_TARGET = { repo: 'acme/widgets', pr: 4 }
const NEW = 'b'.repeat(40)
let moves = 0
/** The head moves on GitHub: each move is a new commit, which no run has reviewed. */
const move = (fake: Fake) => {
  const head = (0xb + moves++).toString(16).repeat(40)
  vi.mocked(fake.io.headSha).mockResolvedValue(head)
  return new HeadMovedError(head, HEAD)
}

beforeEach(() => {
  moves = 0
  root = mkdtempSync(join(tmpdir(), 'run-head-moved-'))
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

describe('run when the head moved before the post', () => {
  it('reviews the new head and posts it, without releasing the claim', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      throw move(fake)
    })
    const { code, line } = await run(fake)
    expect(code).toBe(0)
    expect(line.outcome).toBe('posted')
    expect(line.headSha).toBe(NEW)
    expect(reviewCommand).toHaveBeenCalledTimes(2)
    expect(vi.mocked(reviewCommand).mock.calls[0]?.[0]).toMatchObject({ headSha: HEAD })
    expect(vi.mocked(reviewCommand).mock.calls[1]?.[0]).toMatchObject({ headSha: NEW })
    expect(fake.git.mock.calls.some(([args]) => args.includes(NEW))).toBe(true)
    // The follow-up holds the claim already: it claims nothing anew and is not forced.
    expect(vi.mocked(reviewCommand).mock.calls[1]?.[0]).toMatchObject({
      force: false,
      ownClaim: true,
    })
    // The claim was released once, by the post that finished the run.
    expect(vi.mocked(fake.labelIo.remove).mock.calls).toEqual([
      ['final-review:requested'],
      ['final-review:in-progress'],
    ])
    expect(fake.labels).toEqual([])
  })

  it('puts the request back and says so once the head moved three times', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementation(async () => {
      throw move(fake)
    })
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(reviewCommand).toHaveBeenCalledTimes(3)
    expect(line.problems).toEqual([])
    expect(line.attention).toEqual([expect.stringContaining('the head kept moving')])
    expect(fake.labels).toEqual(['final-review:requested'])
  })

  it('removes a request the author added while the run was claimed, then adds it again', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementation(async () => {
      // The author's re-request lands during the run; count only the release's label calls.
      fake.labels.push('final-review:requested')
      vi.mocked(fake.labelIo.remove).mockClear()
      vi.mocked(fake.labelIo.add).mockClear()
      throw move(fake)
    })
    await run(fake)
    const names = [
      ...vi.mocked(fake.labelIo.remove).mock.calls.map(([name]) => `remove:${name}`),
      ...vi.mocked(fake.labelIo.add).mock.calls.map(([names]) => `add:${names.join()}`),
    ]
    expect(names).toEqual([
      'remove:final-review:in-progress',
      'remove:final-review:requested',
      'add:final-review:requested',
    ])
    expect(fake.labels).toEqual(['final-review:requested'])
  })

  it('reports a requeue that failed after the head moved', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementation(async () => {
      throw move(fake)
    })
    vi.mocked(fake.labelIo.remove).mockImplementation(async (name) => {
      if (name === 'final-review:in-progress') throw new Error('labels are down')
      fake.labels.splice(fake.labels.indexOf(name), 1)
    })
    const { line } = await run(fake)
    expect(line.problems).toEqual(['could not release the claim: labels are down'])
    expect(line.attention).toContain('could not release the claim: labels are down')
  })

  it("stops without posting or releasing when the claim is no longer this run's", async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      fake.labels.splice(fake.labels.indexOf('final-review:in-progress'), 1)
      throw move(fake)
    })
    const { code, line } = await run(fake)
    expect(code).toBe(11)
    expect(line.outcome).toBe('noop')
    expect(reviewCommand).toHaveBeenCalledTimes(1)
    expect(fake.io.postReview).toHaveBeenCalledTimes(1)
    expect(fake.labelIo.remove).not.toHaveBeenCalledWith('final-review:in-progress')
    expect(fake.labels).toEqual([])
  })

  it('stops when a hold appeared while the head moved', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      fake.labels.push('final-review:held')
      throw move(fake)
    })
    expect((await run(fake)).line.outcome).toBe('noop')
    expect(reviewCommand).toHaveBeenCalledTimes(1)
    // The hold stays for the person; only this run's own in-progress label goes.
    expect(fake.labels).toEqual(['final-review:held'])
  })

  it('puts the request back when the new head cannot be read, so it is not stranded', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      vi.mocked(fake.io.listReviews).mockRejectedValue(new Error('GitHub 502'))
      throw move(fake)
    })
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(line.reason).toContain('the moved head could not be set up')
    expect(line.reason).toContain('GitHub 502')
    expect(line.attention).toContain(line.reason)
    expect(fake.labels).toEqual(['final-review:requested'])
  })

  it('puts the request back when the new head cannot be fetched', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      fake.git.mockRejectedValue(new Error('fetch failed'))
      throw move(fake)
    })
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(line.reason).toContain('fetch failed')
    expect(fake.labels).toEqual(['final-review:requested'])
  })

  it('does not review a new head that already has a review, and drops its claim', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      vi.mocked(fake.io.listReviews).mockResolvedValue([
        {
          id: 9,
          url: 'https://github.example/review/9',
          body: marker('Approve', NEW),
          author: APP,
        },
      ])
      // The run that reviewed the new head completed its check.
      fake.checks.runs.push({
        id: 2,
        name: 'Final Code Review',
        head_sha: NEW,
        status: 'completed',
        conclusion: 'success',
      })
      throw move(fake)
    })
    const { code, line } = await run(fake)
    expect(code).toBe(11)
    expect(line.outcome).toBe('noop')
    expect(line.reason).toContain('head already reviewed')
    expect(reviewCommand).toHaveBeenCalledTimes(1)
    // The labels end as an ordinary run's answer to a reviewed head leaves them: no claim, no request.
    expect(fake.labels).toEqual([])
  })

  it('does not review a new head whose earlier review stopped at the cost ceiling', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      const out = join(root, 'ceiling')
      mkdirSync(out)
      writeFileSync(join(out, 'context.json'), JSON.stringify({ headSha: NEW }))
      const summary = { claimed: true, error: CEILING_REACHED, costCeilingReached: true }
      recordReview(fake.deps.tracker(), {
        ...PULL_TARGET,
        out,
        startedAt: 'now',
        ok: false,
        summary,
      })
      throw move(fake)
    })
    const { code, line } = await run(fake)
    expect(code).toBe(11)
    expect(line.reason).toContain('an earlier review of this head stopped')
    expect(reviewCommand).toHaveBeenCalledTimes(1)
    expect(fake.labels).toEqual([])
  })

  it('says plainly that no request label is left when it cannot be added back', async () => {
    const fake = setup()
    let passes = 0
    vi.mocked(fake.io.postReview).mockImplementation(async () => {
      if (++passes === 3)
        vi.mocked(fake.labelIo.add).mockRejectedValue(new Error('labels are down'))
      throw move(fake)
    })
    const { line } = await run(fake)
    expect(line.problems[0]).toContain('has no final-review:requested label and needs a person')
    expect(line.attention.join('\n')).toContain('needs a person')
    expect(fake.labels).toEqual([])
    expect(takeRequeue(fake.deps.tracker(), PULL_TARGET)).toBe(false)
  })

  it('reports a claim it could not drop when the new head needs no review', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      const error = move(fake)
      const out = join(root, 'ceiling')
      mkdirSync(out)
      writeFileSync(join(out, 'context.json'), JSON.stringify({ headSha: NEW }))
      const summary = { claimed: true, error: CEILING_REACHED, costCeilingReached: true }
      recordReview(fake.deps.tracker(), {
        ...PULL_TARGET,
        out,
        startedAt: 'now',
        ok: false,
        summary,
      })
      vi.mocked(fake.labelIo.remove).mockRejectedValue(new Error('labels are down'))
      throw error
    })
    const { line } = await run(fake)
    expect(line.outcome).toBe('noop')
    expect(line.attention).toEqual(['could not release the claim: labels are down'])
  })

  /** The first `review` step: claims like the real one, then does what `during` says. */
  const firstReview = (fake: Fake, during: () => ReturnType<typeof reviewCommand>) => {
    const real = vi.mocked(reviewCommand).getMockImplementation() as typeof reviewCommand
    vi.mocked(reviewCommand).mockImplementationOnce(async (...args) => {
      fake.labels.push('final-review:in-progress')
      return during().catch(() => real(...args))
    })
  }

  it.each([
    ['follow-ups exhausted', 3],
    ['new head setup failed', 1],
  ] as const)('keeps the hold and focus checks on retry after %s', async (_, count) => {
    const fake = makeFake(root, { labeledBy: APP })
    const focus = join(root, 'focus.txt')
    writeFileSync(focus, '- check retries\n- check logging\n')
    for (let pass = 0; pass < count; pass++) {
      vi.mocked(reviewCommand).mockImplementationOnce(async () => {
        if (pass === 0) fake.labels.push(DEFAULT_LABELS.processing)
        if (count === 1) vi.mocked(fake.io.listReviews).mockRejectedValueOnce(new Error('502'))
        const error = move(fake)
        return { ok: false, summary: { claimed: true, headMoved: true, error: error.message } }
      })
    }
    const first = await runWith(fake, stdout, { ...PULL, post: 'hold', focus })
    expect(first.code).toBe(13)
    expect(reviewCommand).toHaveBeenCalledTimes(count)
    expect(fake.labels).toEqual([DEFAULT_LABELS.requested])
    rmSync(focus)
    expect(takeRequeue(fake.deps.tracker(), PULL_TARGET, await fake.io.headSha())).toBe(true)
    stdout.length = 0
    const { line } = await run(fake)
    expect(line.held).toContain('post-hold')
    expect(fake.io.postReview).not.toHaveBeenCalled()
    expect(vi.mocked(reviewCommand).mock.calls[count]?.[0]).toMatchObject({
      focusPoints: ['check retries', 'check logging'],
    })
  })

  it('reviews the new head when the head moves during the review steps, under the same claim', async () => {
    const fake = setup()
    firstReview(fake, async () => {
      const error = move(fake)
      return { ok: false, summary: { claimed: true, headMoved: true, error: error.message } }
    })
    const { code, line } = await run(fake)
    expect(code).toBe(0)
    expect(line.outcome).toBe('posted')
    expect(reviewCommand).toHaveBeenCalledTimes(2)
    expect(vi.mocked(reviewCommand).mock.calls[0]?.[0]).toMatchObject({ keepClaimOnMove: true })
    expect(vi.mocked(reviewCommand).mock.calls[1]?.[0]).toMatchObject({ ownClaim: true })
    expect(fake.labels).toEqual([])
  })

  it('looks at the new head again when the head moved before the claim, as a first run would', async () => {
    const fake = setup()
    vi.mocked(reviewCommand).mockImplementationOnce(async () => {
      move(fake)
      return { ok: true, summary: { claimed: false, reason: 'head moved' } }
    })
    const { code, line } = await run(fake)
    expect(code).toBe(0)
    expect(line.outcome).toBe('posted')
    expect(reviewCommand).toHaveBeenCalledTimes(2)
    expect(vi.mocked(reviewCommand).mock.calls[1]?.[0]).not.toHaveProperty('ownClaim', true)
    expect(fake.labels).toEqual([])
  })

  it('ends without a review when the head moved before the claim to one already reviewed', async () => {
    const fake = setup()
    vi.mocked(reviewCommand).mockImplementationOnce(async () => {
      move(fake)
      vi.mocked(fake.io.listReviews).mockResolvedValue([
        {
          id: 9,
          url: 'https://github.example/review/9',
          body: marker('Approve', NEW),
          author: APP,
        },
      ])
      // The run that reviewed the new head completed its check.
      fake.checks.runs.push({
        id: 2,
        name: 'Final Code Review',
        head_sha: NEW,
        status: 'completed',
        conclusion: 'success',
      })
      return { ok: true, summary: { claimed: false, reason: 'head moved' } }
    })
    const { code, line } = await run(fake)
    expect(code).toBe(11)
    expect(line.reason).toContain('head already reviewed')
    expect(reviewCommand).toHaveBeenCalledTimes(1)
  })

  it('keeps a hold when releasing the lost follow-up claim fails', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      vi.mocked(reviewCommand).mockImplementationOnce(async (values) => {
        fake.labels.push(DEFAULT_LABELS.held)
        vi.mocked(fake.labelIo.remove).mockRejectedValueOnce(new Error('label write failed'))
        const claim = await claimReview(fake.labelIo, DEFAULT_LABELS, {
          ownClaim: values.ownClaim === true,
        })
        return { ok: true, summary: { ...claim } }
      })
      throw move(fake)
    })
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(fake.labels).toContain(DEFAULT_LABELS.held)
    expect(fake.labels).not.toContain(DEFAULT_LABELS.requested)
    expect(line.attention).toContainEqual(expect.stringContaining(DEFAULT_LABELS.processing))
    expect(takeRequeue(fake.deps.tracker(), PULL_TARGET)).toBe(false)
  })

  it('puts the request back when the follow-up claim step throws', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      vi.mocked(reviewCommand).mockImplementationOnce(async () => {
        throw new Error('labels are down')
      })
      throw move(fake)
    })
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(line.reason).toContain('the moved head could not be set up')
    expect(line.reason).toContain('labels are down')
    expect(fake.labels).toEqual(['final-review:requested'])
  })
  it('records no head when the follow-up review stage throws, so wait offers the pull request', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      const error = move(fake)
      vi.mocked(reviewCommand).mockImplementationOnce(async () => {
        throw new Error('the review stage failed')
      })
      throw error
    })
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(line.reason).toContain('the review stage failed')
    // The head is the live one, yet the request is a retry: the record must not name it.
    expect(takeRequeue(fake.deps.tracker(), PULL_TARGET, NEW)).toBe(true)
  })
})

it('reports an inactive claim on a head reached before claiming', async () => {
  const fake = setup()
  vi.mocked(reviewCommand).mockImplementationOnce(async () => {
    move(fake)
    fake.labels.push(DEFAULT_LABELS.processing)
    return { ok: true, summary: { claimed: false, reason: 'head moved' } }
  })
  const { line } = await run(fake)
  expect(line.reason).toBe('already in progress')
  expect(line.problems.join(' ')).toContain('no active check')
})
