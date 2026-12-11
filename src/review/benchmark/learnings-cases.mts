import type { LearningSummary } from '../../learnings/client.mts'

/**
 * One change and the learnings a search would offer for it. `expected` must all be kept and no
 * `excluded` one may be: a learning in neither list is not graded.
 */
export type LearningsCase = {
  id: string
  title: string
  paths: string[]
  offered: LearningSummary[]
  expected: string[]
  excluded: string[]
}

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string')

function offeredOf(id: string, raw: unknown): LearningSummary[] {
  if (!Array.isArray(raw) || raw.length === 0)
    throw new Error(`bench-learnings ${id}: offered must be a non-empty list.`)
  return raw.map((entry: Record<string, unknown>) => {
    if (
      typeof entry.id !== 'string' ||
      typeof entry.title !== 'string' ||
      typeof entry.description !== 'string' ||
      !strings(entry.paths)
    )
      throw new Error(
        `bench-learnings ${id}: each offered learning needs id, title, description and paths.`,
      )
    return {
      id: entry.id,
      title: entry.title,
      description: entry.description,
      paths: entry.paths,
      branch: null,
    }
  })
}

export function parseLearningsCases(raw: unknown): LearningsCase[] {
  if (!Array.isArray(raw) || raw.length === 0)
    throw new Error('bench-learnings: cases must be a list.')
  const ids = new Set<string>()
  return raw.map((entry: Record<string, unknown>) => {
    const { id, title, paths, expected, excluded } = entry
    if (typeof id !== 'string' || id === '' || ids.has(id))
      throw new Error('bench-learnings: every case needs a unique id.')
    ids.add(id)
    if (typeof title !== 'string' || !strings(paths) || paths.length === 0)
      throw new Error(`bench-learnings ${id}: title and a non-empty paths list are required.`)
    if (!strings(expected) || !strings(excluded))
      throw new Error(`bench-learnings ${id}: expected and excluded must be lists of ids.`)
    const offered = offeredOf(id, entry.offered)
    const known = new Set(offered.map((learning) => learning.id))
    const unknown = [...expected, ...excluded].filter((name) => !known.has(name))
    if (unknown.length > 0)
      throw new Error(`bench-learnings ${id}: ${unknown.join(', ')} is not offered.`)
    if (expected.some((name) => excluded.includes(name)))
      throw new Error(`bench-learnings ${id}: an id is both expected and excluded.`)
    return { id, title, paths, offered, expected, excluded }
  })
}
