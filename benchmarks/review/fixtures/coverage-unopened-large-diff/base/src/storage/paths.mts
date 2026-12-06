import { posix } from 'node:path'

import { logger } from '../logger.mts'

/** A storage key built from user-supplied parts; `..` and absolute parts are refused. */
export function keyFor(...parts: string[]): string {
  const cleaned = parts.map((part) => part.replace(/\\/gu, '/'))
  for (const part of cleaned) {
    if (part.startsWith('/') || part.split('/').includes('..')) {
      logger.warn('unsafe storage key part', { length: part.length })
      throw new Error('storage key parts must be relative and stay inside the bucket')
    }
  }
  return posix.normalize(cleaned.join('/')).replace(/^\.\//u, '')
}

export function extension(key: string): string {
  return posix.extname(key).slice(1).toLowerCase()
}

export function withSuffix(key: string, suffix: string): string {
  const ext = posix.extname(key)
  return `${key.slice(0, key.length - ext.length)}${suffix}${ext}`
}

export function shard(id: string, depth = 2): string {
  const parts = Array.from({ length: depth }, (_, at) =>
    id.slice(at * 2, at * 2 + 2).padEnd(2, '0'),
  )
  return `${parts.join('/')}/${id}`
}
