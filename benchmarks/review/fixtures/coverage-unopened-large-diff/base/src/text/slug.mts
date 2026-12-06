import { logger } from '../logger.mts'

/** Turns a title into a url slug: accents dropped, words joined by hyphens, at most `max` characters. */
export function slugify(title: string, max = 60): string {
  const slug = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, max)
    .replace(/-+$/u, '')
  if (slug === '') logger.debug('title has no slug characters', { length: title.length })
  return slug
}

/** The first free slug: `base`, then `base-2`, `base-3`, and so on. */
export function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base
  let suffix = 2
  while (taken.has(`${base}-${suffix}`)) suffix += 1
  return `${base}-${suffix}`
}

export function isSlug(value: string): boolean {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/u.test(value)
}
