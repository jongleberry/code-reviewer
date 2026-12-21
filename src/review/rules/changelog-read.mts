const TIMEOUT_MS = 5000
const MAX_RESPONSE = 4 * 1024 * 1024

export class QuotaExhausted extends Error {}

export async function read(url: string, raw = false, token?: string): Promise<string | undefined> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'error',
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/json',
    },
  })
  if (response.status === 404) return undefined
  const forbidden = response.status === 403
  if (
    response.status === 429 ||
    (forbidden &&
      (response.headers.get('x-ratelimit-remaining') === '0' ||
        response.headers.has('retry-after')))
  )
    throw new QuotaExhausted()
  if ((!response.ok && !forbidden) || !response.body) throw new Error('Changelog read failed')
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > MAX_RESPONSE) throw new Error('Changelog response too large')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (forbidden) {
    if (/rate limit (?:exceeded|reached)|secondary rate limit/iu.test(text))
      throw new QuotaExhausted()
    throw new Error('Changelog read forbidden')
  }
  return text
}
