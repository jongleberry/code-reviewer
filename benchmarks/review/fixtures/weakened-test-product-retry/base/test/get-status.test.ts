import { expect, it } from 'vitest'

import { getStatus } from '../src/get-status.ts'

it('returns the status text', async () => {
  const io = { fetch: async () => new Response('ready') }
  expect(await getStatus(io, 'https://status.example')).toBe('ready')
})
