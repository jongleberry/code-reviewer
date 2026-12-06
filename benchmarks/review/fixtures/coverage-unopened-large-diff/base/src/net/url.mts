import { logger } from '../logger.mts'

const TRACKING = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'fbclid', 'gclid'])

/** Lower-cases the host, drops the fragment and tracking parameters, and sorts what is left. */
export function canonical(input: string): string | undefined {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    logger.debug('not a url', { length: input.length })
    return undefined
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
  url.hash = ''
  for (const name of [...url.searchParams.keys()]) {
    if (TRACKING.has(name)) url.searchParams.delete(name)
  }
  url.searchParams.sort()
  return url.toString().replace(/\/$/u, '')
}

export function sameSite(a: string, b: string): boolean {
  const left = canonical(a)
  const right = canonical(b)
  return left !== undefined && right !== undefined && new URL(left).host === new URL(right).host
}

export function withParams(base: string, params: Record<string, string | number>): string {
  const url = new URL(base)
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value))
  return url.toString()
}
