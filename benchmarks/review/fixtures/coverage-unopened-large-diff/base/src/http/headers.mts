import { logger } from '../logger.mts'

export type Headers = Record<string, string>

/** Lower-cases the names so lookups do not depend on how a client wrote them. */
export function normalize(headers: Record<string, string | string[] | undefined>): Headers {
  const result: Headers = {}
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue
    result[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value
  }
  return result
}

export function bearerToken(headers: Headers): string | undefined {
  const match = /^Bearer\s+(\S+)$/u.exec(headers.authorization ?? '')
  if (match === null && headers.authorization !== undefined)
    logger.debug('authorization is not a bearer token', {})
  return match?.[1]
}

export function parseCacheControl(value: string | undefined): Record<string, number | true> {
  const directives: Record<string, number | true> = {}
  for (const part of (value ?? '').split(',')) {
    const [name, argument] = part.trim().toLowerCase().split('=')
    if (name === undefined || name === '') continue
    directives[name] = argument === undefined ? true : Number(argument)
  }
  return directives
}

export function contentLength(headers: Headers): number | undefined {
  const value = Number(headers['content-length'])
  return Number.isInteger(value) && value >= 0 ? value : undefined
}
