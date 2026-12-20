/** The origin of a saved note, as the service stores it. */
export type NoteSource = {
  harness: string
  model: string
  sessionId: string
  pr?: number
  commit?: string
  evidence?: string
}

/** A note saved on a pull request branch, read whole so it can be promoted or archived. */
export type BranchNote = {
  id: string
  version: number
  repository: string
  paths: string[]
  title: string
  description: string
  markdown: string
  source: NoteSource
}

/** The branch notes of one pull request. `truncated` when the bound left some unread. */
export type BranchNotes = { notes: BranchNote[]; truncated: boolean }

/** What the daily sweep does with notes saved on a pull request branch. */
export type LearningsPromotion = {
  branchNotes(repository: string, branch: string): Promise<BranchNotes>
  /** Moves the note to the default branch in place, with the merge commit as its source commit. */
  promote(note: BranchNote, mergeCommit: string, text: string): Promise<void>
  /** Archives a note whose change never reached the default branch. */
  archive(note: BranchNote, text: string, source: NoteSource): Promise<void>
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** Branch notes read per pull request in one sweep; the rest wait for the next. */
export const MAX_BRANCH_NOTES = 50

/** One call to the service: method, route and body; throws on a failed status. */
export type LearningsCall = (method: string, route: string, body?: unknown) => Promise<unknown>

function branchNote(value: unknown): BranchNote {
  const text = (field: unknown) => (typeof field === 'string' ? field : undefined)
  if (
    !isObject(value) ||
    typeof value.id !== 'string' ||
    typeof value.version !== 'number' ||
    !Array.isArray(value.paths) ||
    !isObject(value.source)
  )
    throw new Error('the learnings service returned a learning without id, version or source')
  const { source } = value
  const { harness, model, sessionId, commit, evidence } = {
    harness: text(source.harness),
    model: text(source.model),
    sessionId: text(source.sessionId),
    commit: text(source.commit),
    evidence: text(source.evidence),
  }
  if (
    harness === undefined ||
    model === undefined ||
    sessionId === undefined ||
    text(value.repository) === undefined ||
    text(value.title) === undefined ||
    text(value.description) === undefined ||
    text(value.markdown) === undefined
  )
    throw new Error(`the learnings service returned learning ${value.id} with a missing field`)
  return {
    id: value.id,
    version: value.version,
    repository: value.repository as string,
    paths: value.paths.filter((path): path is string => typeof path === 'string'),
    title: value.title as string,
    description: value.description as string,
    markdown: value.markdown as string,
    source: {
      harness,
      model,
      sessionId,
      ...(typeof source.pr === 'number' ? { pr: source.pr } : {}),
      ...(commit === undefined ? {} : { commit }),
      ...(evidence === undefined ? {} : { evidence }),
    },
  }
}

export function createPromotion(call: LearningsCall): LearningsPromotion {
  return {
    async branchNotes(repository, branch) {
      const answer = await call('POST', '/v1/search', {
        repository,
        branches: [branch],
        limit: MAX_BRANCH_NOTES,
        countUsage: false,
      })
      if (!isObject(answer) || !Array.isArray(answer.results))
        throw new Error('the learnings service returned a search without results')
      const notes: BranchNote[] = []
      for (const result of answer.results.slice(0, MAX_BRANCH_NOTES)) {
        if (!isObject(result) || typeof result.id !== 'string')
          throw new Error('the learnings service returned a learning without an id')
        const { id } = result
        notes.push(
          branchNote(await call('GET', `/v1/learnings/${encodeURIComponent(id)}?countUsage=false`)),
        )
      }
      return { notes, truncated: typeof answer.nextCursor === 'string' }
    },
    async promote(note, mergeCommit, text) {
      await call('PATCH', `/v1/learnings/${encodeURIComponent(note.id)}`, {
        repository: note.repository,
        paths: note.paths,
        title: note.title,
        description: note.description,
        markdown: note.markdown,
        source: { ...note.source, commit: mergeCommit },
        branch: null,
        version: note.version,
        note: text,
      })
    },
    async archive(note, text, source) {
      await call('POST', `/v1/learnings/${encodeURIComponent(note.id)}/archive`, {
        version: note.version,
        note: text,
        source,
      })
    },
  }
}
