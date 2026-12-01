import { expect, it } from 'vitest'

import { notifyAll } from './notify.mts'

it('calls send for each reminder', async () => {
  const sent: string[] = []
  const count = await notifyAll([{ userId: 'a', text: 'hi' }], async (reminder) => {
    sent.push(reminder.userId)
  })
  expect(sent).toEqual(['a'])
  expect(count).toBe(1)
})
