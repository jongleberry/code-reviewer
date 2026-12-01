import { expect, it } from 'vitest'

import { notifyAll } from './notify.mts'

it('calls send for each reminder', async () => {
  const sent: string[] = []
  await notifyAll([{ userId: 'a', text: 'hi' }], async (reminder) => {
    sent.push(reminder.userId)
  })
  expect(sent).toEqual(['a'])
})
