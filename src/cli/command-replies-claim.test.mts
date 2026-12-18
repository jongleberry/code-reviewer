import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { runRepliesCommand } from './command-replies.mts'
import { VALUES, dropRoot, makeRoot, model, run, setup } from './command-replies-fake-io.mts'

beforeEach(makeRoot)

afterEach(() => {
  vi.restoreAllMocks()
  dropRoot()
})

const PROCESSING = 'final-review:in-progress'

describe('replies claim the pull request', () => {
  it('holds the in-progress label while it works and gives it back after', async () => {
    const fake = setup()
    const during: string[][] = []
    fake.deps.exec.mockImplementation(async () => {
      during.push([...fake.labels])
      return model([{ thread: 'T1', outcome: 'settled', why: 'Declared.' }])
    })
    await run(fake)
    expect(during).toEqual([[PROCESSING]])
    expect(fake.labels).toEqual([])
  })

  it('refuses a claim another run took between the first read and the claim', async () => {
    const fake = setup()
    fake.labelIo.labels.mockResolvedValueOnce([]).mockResolvedValue([PROCESSING])
    const line = await run(fake)
    expect(line).toMatchObject({ outcome: 'noop', exitCode: 11 })
    expect(line.reason).toContain(PROCESSING)
    expect(fake.deps.exec).not.toHaveBeenCalled()
    expect(fake.reply).not.toHaveBeenCalled()
    expect(fake.io.postReview).not.toHaveBeenCalled()
    expect(fake.labelIo.remove).not.toHaveBeenCalled()
  })

  it('releases the claim when the model call fails, and when a write throws', async () => {
    const failed = setup()
    failed.deps.exec.mockRejectedValue(new Error('no model'))
    expect((await run(failed)).outcome).toBe('error')
    expect(failed.labels).toEqual([])
    const threw = setup({ postFails: true })
    await expect(run(threw)).rejects.toThrow('GitHub is down')
    expect(threw.labels).toEqual([])
    expect(threw.reply).not.toHaveBeenCalled()
  })

  it.each([
    { authMode: 'gh' as const, attention: ['calls use the local gh login'] },
    { authMode: 'app' as const, attention: [] },
  ])(
    'prints a failed review post as an error line ($authMode)',
    async ({ authMode, attention }) => {
      const fake = setup({ authMode, postFails: true })
      const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
      expect(await runRepliesCommand(VALUES, fake.deps as never)).toBe(13)
      const printed = JSON.parse(String(write.mock.calls[0]?.[0]))
      expect(printed).toMatchObject({ outcome: 'error', reason: 'GitHub is down', attention })
      expect(fake.labels).toEqual([])
    },
  )

  it('names no identity when the run fails before it writes', async () => {
    const fake = setup({ authMode: 'gh' })
    fake.io.trustedAuthors.mockRejectedValue(new Error('GitHub is down'))
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    expect(await runRepliesCommand(VALUES, fake.deps as never)).toBe(13)
    const printed = JSON.parse(String(write.mock.calls[0]?.[0]))
    expect(printed).toMatchObject({ outcome: 'error', reason: 'GitHub is down', attention: [] })
  })

  it('names no identity when the head moves just before the post', async () => {
    const fake = setup({ authMode: 'gh' })
    const head = await fake.io.headSha()
    // The head moves after the run's own check before writing, so the post's check finds it.
    let reads = 0
    fake.io.headSha.mockImplementation(async () => {
      if (fake.deps.exec.mock.calls.length > 0) reads += 1
      return reads >= 2 ? 'f'.repeat(40) : head
    })
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    expect(await runRepliesCommand(VALUES, fake.deps as never)).toBe(13)
    const printed = JSON.parse(String(write.mock.calls[0]?.[0]))
    expect(printed).toMatchObject({ outcome: 'error', attention: [] })
    expect(printed.reason).toContain('f'.repeat(12))
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })

  it('names the login when the posted review is missing from the read-back', async () => {
    const fake = setup({ authMode: 'gh', unconfirmed: true })
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    expect(await runRepliesCommand(VALUES, fake.deps as never)).toBe(13)
    const printed = JSON.parse(String(write.mock.calls[0]?.[0]))
    expect(printed).toMatchObject({ outcome: 'error', attention: ['calls use the local gh login'] })
    expect(fake.io.postReview).toHaveBeenCalled()
  })

  it('says so when the claim could not be given back', async () => {
    // An open reply posts no review, so the release is what takes in-progress off.
    const fake = setup({
      answer: model([{ thread: 'T1', outcome: 'open', why: 'No evidence.' }]),
    })
    fake.labelIo.remove.mockImplementation(async (name) => {
      if (name === PROCESSING) throw new Error('labels unavailable')
      fake.labels.splice(fake.labels.indexOf(name), 1)
    })
    const line = await run(fake)
    expect(line.attention.join(' ')).toContain('could not release the claim: labels unavailable')
  })

  it('still throws the failure when the claim cannot be given back after it', async () => {
    const fake = setup({ postFails: true })
    fake.labelIo.remove.mockImplementation(async (name) => {
      if (name === PROCESSING) throw new Error('labels unavailable')
      fake.labels.splice(fake.labels.indexOf(name), 1)
    })
    await expect(run(fake)).rejects.toThrow('GitHub is down')
  })

  it('costs nothing known when no step reports a cost', async () => {
    const fake = setup({
      answer: JSON.stringify({
        type: 'result',
        num_turns: 1,
        structured_output: {
          judgments: [{ thread: 'T1', outcome: 'open', why: 'No evidence.' }],
        },
      }),
    })
    expect((await run(fake)).costUsd).toBeNull()
  })

  it('takes no claim when it only holds', async () => {
    const fake = setup()
    await run(fake, { ...VALUES, post: 'hold' })
    expect(fake.labelIo.add).not.toHaveBeenCalled()
    expect(fake.labels).toEqual([])
  })

  it('writes nothing when another review by this reviewer lands while the replies are judged', async () => {
    const fake = setup({ landedAt: 3 })
    const line = await run(fake)
    expect(line).toMatchObject({ outcome: 'noop', exitCode: 11 })
    expect(line.reason).toContain('newer review')
    expect(fake.reply).not.toHaveBeenCalled()
    expect(fake.io.postReview).not.toHaveBeenCalled()
    expect(fake.graphql).not.toHaveBeenCalled()
    expect(fake.labels).toEqual([])
  })

  it('loses the claim when a review landed before it was taken', async () => {
    const fake = setup({ landedAt: 2 })
    const line = await run(fake)
    expect(line).toMatchObject({ outcome: 'noop' })
    expect(line.reason).toContain('claim lost')
    expect(fake.deps.exec).not.toHaveBeenCalled()
  })
})
