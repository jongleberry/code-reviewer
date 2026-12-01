import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { APP, commentEvent, marker, result, setup, type Setup } from './wait-fake-io.mts'
import { wait } from './wait.mts'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wait-pending-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function start(options: Omit<Setup, 'stateDir'>) {
  const fake = setup({ ...options, stateDir: dir })
  return { ...fake, go: () => wait(fake.waitOptions, fake.deps, fake.run) }
}

const mine = { labels: [], reviews: [marker('Request-Changes')] }

describe('wait: a reply that waits on the in-progress label', () => {
  it('does not read the earlier review again for a reply that waits', async () => {
    const fake = start({ ...mine, calls: [result([commentEvent(4)]), result([]), result([])] })
    fake.labelIo.labels.mockResolvedValue(['final-review:in-progress'])
    await fake.go()
    expect(fake.io.listReviews).toHaveBeenCalledTimes(1)
    expect(fake.labelIo.labels).toHaveBeenCalledTimes(3)
  })

  it('drops a waiting reply whose root comment was deleted while it waits', async () => {
    const fake = start({ ...mine, calls: [result([commentEvent(4)]), result([])] })
    fake.labelIo.labels.mockResolvedValue(['final-review:in-progress'])
    fake.commentAuthor.mockResolvedValueOnce(APP).mockResolvedValue(undefined)
    expect((await fake.go()).dropped.gone).toBe(1)
    expect(fake.replies).not.toHaveBeenCalled()
  })

  it('drops a waiting reply when the pull request closes while it waits', async () => {
    const fake = start({ ...mine, calls: [result([commentEvent(4)]), result([])] })
    fake.labelIo.labels.mockResolvedValue(['final-review:in-progress'])
    fake.isOpen.mockResolvedValueOnce(true).mockResolvedValue(false)
    expect((await fake.go()).dropped.closed).toBe(1)
    expect(fake.replies).not.toHaveBeenCalled()
  })
})
