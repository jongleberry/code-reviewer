import { expect, it } from 'vitest'

import { getStatus } from '../src/get-status.ts'

function fakeIo(responses: Response[]) {
  const urls: string[] = []
  const waits: number[] = []
  return {
    urls,
    waits,
    fetch: async (url: string) => {
      urls.push(url)
      return responses.shift() ?? new Response('unexpected read', { status: 500 })
    },
    sleep: async (ms: number) => {
      waits.push(ms)
    },
  }
}

it('returns the status text', async () => {
  const io = fakeIo([new Response('ready')])
  expect(await getStatus(io, 'https://status.example')).toBe('ready')
  expect(io.urls).toEqual(['https://status.example/status'])
})

it('passes the timeout to the service', async () => {
  const io = fakeIo([new Response('ready')])
  await getStatus(io, 'https://status.example', { timeout: '30m' })
  expect(io.urls).toEqual(['https://status.example/status?wait=30m'])
})

it('reads again after a 503, waiting longer each time', async () => {
  const busy = () => new Response('', { status: 503 })
  const io = fakeIo([busy(), busy(), new Response('ready')])
  expect(await getStatus(io, 'https://status.example')).toBe('ready')
  expect(io.waits).toEqual([200, 400])
})

it('fails after three 503s', async () => {
  const io = fakeIo([503, 503, 503].map((status) => new Response('', { status })))
  await expect(getStatus(io, 'https://status.example')).rejects.toThrow('status read failed: 503')
  expect(io.urls).toHaveLength(3)
})

it('does not read again after another error', async () => {
  const io = fakeIo([new Response('', { status: 404 })])
  await expect(getStatus(io, 'https://status.example')).rejects.toThrow('status read failed: 404')
  expect(io.urls).toHaveLength(1)
})
