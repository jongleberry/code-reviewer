import { logger } from '../logger.mts'

export type Hit = { id: string; title: string; body: string; updatedAt: number }

export type Scored = Hit & { score: number }

function occurrences(text: string, term: string): number {
  let count = 0
  for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + term.length)) count += 1
  return count
}

/** Title matches count three times a body match; newer documents break ties. */
export function rank(hits: readonly Hit[], terms: readonly string[], limit = 20): Scored[] {
  const lowered = terms.map((term) => term.toLowerCase()).filter((term) => term !== '')
  const scored = hits
    .map((hit) => {
      const title = hit.title.toLowerCase()
      const body = hit.body.toLowerCase()
      const score = lowered.reduce(
        (sum, term) => sum + 3 * occurrences(title, term) + occurrences(body, term),
        0,
      )
      return { ...hit, score }
    })
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt)
  logger.debug('ranked', { candidates: hits.length, matched: scored.length })
  return scored.slice(0, limit)
}

export function snippet(body: string, term: string, radius = 40): string {
  const at = body.toLowerCase().indexOf(term.toLowerCase())
  if (at === -1) return body.slice(0, radius * 2)
  return body.slice(Math.max(0, at - radius), at + term.length + radius)
}
