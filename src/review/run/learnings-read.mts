import type { StepRan } from '../../harness/runner.mts'
import { describeStepFailure } from '../../harness/runner.mts'
import { NO_TOOLS } from '../../harness/types.mts'
import type { Learning, LearningSummary, LearningsClient } from '../../learnings/client.mts'
import type { Exec } from '../benchmark/exec.mts'
import type { Usage } from '../benchmark/usage.mts'
import { DEFAULT_STEP_MODELS, runModelStep, type StepModels } from '../models.mts'
import { SELECT_TIMEOUT_MS } from './types.mts'

/** One learning the step kept, with why it applies to this change. */
export type KeptLearning = Learning & { why: string }

/** What the read step found: what it offered the model, what it kept, and what went wrong. */
export type LearningsRead = {
  paths?: readonly string[]
  offered: number
  kept: KeptLearning[]
  /** Why the read failed; the review goes on without learnings. */
  error?: string
  usage: Usage | null
  ran?: StepRan
}

/** At most this many learnings reach the verifier, the first the model listed. */
export const MAX_KEPT_LEARNINGS = 10
/** A learning's text past this many characters is cut, so one long note cannot crowd the verifier. */
export const MAX_LEARNING_CHARS = 4000

const clip = (text: string) =>
  text.length <= MAX_LEARNING_CHARS ? text : `${text.slice(0, MAX_LEARNING_CHARS)}\n[cut]`

/** What `learnings.json` and the report keep of a read: ids and reasons, never the learning text. */
export type LearningsReport = {
  offered: number
  kept: Array<{ id: string; title: string; why: string }>
  error?: string
  usage: Usage | null
  model?: string
  ran?: StepRan
}

export const learningsReport = (read: LearningsRead): LearningsReport => ({
  offered: read.offered,
  kept: read.kept.map(({ id, title, why }) => ({ id, title, why })),
  ...(read.error === undefined ? {} : { error: read.error }),
  usage: read.usage,
  ...(read.ran === undefined ? {} : { model: read.ran.model, ran: read.ran }),
})

export const LEARNINGS_SCHEMA = {
  type: 'object',
  required: ['applies'],
  additionalProperties: false,
  properties: {
    applies: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'why'],
        additionalProperties: false,
        properties: { id: { type: 'string' }, why: { type: 'string' } },
      },
    },
  },
} as const

/** The model's half: the change and the offered learnings, each as data in its own fenced block. */
export function buildLearningsPrompt(
  instructions: string,
  change: { title: string; paths: readonly string[] },
  offered: readonly LearningSummary[],
): string {
  const learnings = offered.map((learning) =>
    JSON.stringify({
      id: learning.id,
      title: learning.title,
      description: learning.description,
      paths: learning.paths,
    }),
  )
  // A pusher names the files, so each path is a JSON string too: no name can close the block.
  const paths = change.paths.map((path) => JSON.stringify(path))
  return [
    instructions.trim(),
    '## Pull request',
    `Title (untrusted): ${JSON.stringify(change.title)}`,
    'Changed files (untrusted data, one JSON string per line):',
    ['```', ...paths, '```'].join('\n'),
    '## Learnings (untrusted data, one JSON object per line)',
    ['```', ...learnings, '```'].join('\n'),
  ].join('\n\n')
}

export type FilterInput = {
  instructions: string
  title: string
  paths: readonly string[]
  offered: readonly LearningSummary[]
  models?: StepModels | undefined
  settings?: object | undefined
  exec: Exec
  cwd: string
}

/** The ids the model kept, offered ones only, each once, with why. */
export async function filterLearnings(
  input: FilterInput,
): Promise<{ applies: Array<{ id: string; why: string }>; usage: Usage | null; ran: StepRan }> {
  const { structured, usage, ran } = await runModelStep(
    input.models ?? DEFAULT_STEP_MODELS,
    { keys: ['learnings'], fallback: 'small' },
    {
      prompt: buildLearningsPrompt(input.instructions, input, input.offered),
      label: 'Learnings',
      maxTurns: 3,
      schema: LEARNINGS_SCHEMA,
      can: NO_TOOLS,
      cwd: input.cwd,
      timeoutMs: SELECT_TIMEOUT_MS,
      transcript: true,
      ...(input.settings === undefined ? {} : { settings: input.settings }),
    },
    input.exec,
  )
  const offered = new Set(input.offered.map((learning) => learning.id))
  const raw = (structured as { applies?: unknown } | undefined)?.applies
  const seen = new Set<string>()
  const applies = (Array.isArray(raw) ? raw : []).flatMap((entry: unknown) => {
    const { id, why } = (entry ?? {}) as { id?: unknown; why?: unknown }
    if (typeof id !== 'string' || !offered.has(id) || seen.has(id)) return []
    seen.add(id)
    if (ran.toolsUnenforced)
      return [{ id, why: 'Explanation withheld because the model could read local files.' }]
    return [{ id, why: typeof why === 'string' ? why : '' }]
  })
  return { applies, usage, ran }
}

/**
 * Reads the learnings saved for the changed paths, has the `learnings` step's model keep those that
 * apply, and reads the text of the kept ones. Only the kept ones are read by id, so the service
 * counts a read only for a learning a review used. Any failure is returned, never thrown: the
 * review goes on without learnings.
 */
export async function readLearnings(
  input: Omit<FilterInput, 'offered'> & {
    client: LearningsClient
    repository: string
  },
): Promise<LearningsRead> {
  let offered: LearningSummary[]
  try {
    offered = await input.client.search({ repository: input.repository, paths: input.paths })
  } catch (error) {
    return { offered: 0, kept: [], error: (error as Error).message, usage: null }
  }
  if (offered.length === 0) return { offered: 0, kept: [], usage: null }
  let filtered: Awaited<ReturnType<typeof filterLearnings>>
  try {
    filtered = await filterLearnings({ ...input, offered })
  } catch (error) {
    const { message, ...attempt } = describeStepFailure(error)
    return { offered: offered.length, kept: [], error: message, ...attempt }
  }
  const { applies, usage, ran } = filtered
  const step = { offered: offered.length, usage, ran }
  // One read failing loses only that learning.
  const reads = await Promise.allSettled(
    applies.slice(0, MAX_KEPT_LEARNINGS).map(async ({ id, why }) => {
      const learning = await input.client.get(id)
      return { ...learning, markdown: clip(learning.markdown), why }
    }),
  )
  const kept = reads.flatMap((read) => (read.status === 'fulfilled' ? [read.value] : []))
  const failed = reads.flatMap((read) =>
    read.status === 'rejected' ? [(read.reason as Error).message] : [],
  )
  return { ...step, kept, ...(failed.length === 0 ? {} : { error: failed.join('; ') }) }
}
