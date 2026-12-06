import { logger } from '../logger.mts'

const STOP_WORDS = new Set(['a', 'an', 'and', 'the', 'of', 'to', 'in', 'is', 'it', 'for'])

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token !== '' && !STOP_WORDS.has(token))
}

/** Prefix n-grams of a token, used to match as the user types. */
export function prefixes(token: string, min = 2): string[] {
  const result: string[] = []
  for (let length = min; length <= token.length; length += 1) result.push(token.slice(0, length))
  return result
}

export function termFrequencies(tokens: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1)
  return counts
}

export function indexDocument(id: string, text: string): Map<string, string[]> {
  const index = new Map<string, string[]>()
  for (const token of new Set(tokenize(text))) index.set(token, [id])
  if (index.size === 0) logger.debug('document has no indexable tokens', { id })
  return index
}
