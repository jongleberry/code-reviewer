import { logger } from '../logger.mts'

const SUPPORTED = ['en', 'de', 'fr', 'es', 'ja'] as const

export type Locale = (typeof SUPPORTED)[number]

export const DEFAULT_LOCALE: Locale = 'en'

/** Picks the best supported locale from an Accept-Language header. */
export function negotiate(header: string | undefined): Locale {
  const wanted = (header ?? '')
    .split(',')
    .map((part) => {
      const [tag, q] = part.trim().split(';q=')
      return {
        tag: (tag ?? '').toLowerCase().split('-')[0] ?? '',
        weight: q === undefined ? 1 : Number(q),
      }
    })
    .filter((entry) => entry.tag !== '' && Number.isFinite(entry.weight))
    .sort((a, b) => b.weight - a.weight)
  for (const entry of wanted) {
    const match = SUPPORTED.find((locale) => locale === entry.tag)
    if (match !== undefined) return match
  }
  logger.debug('no supported locale requested, using the default', { header: header ?? '' })
  return DEFAULT_LOCALE
}

export function isSupported(tag: string): tag is Locale {
  return (SUPPORTED as readonly string[]).includes(tag)
}
