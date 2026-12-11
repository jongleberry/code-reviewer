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
  offered: number
  kept: KeptLearning[]
  /** Why the read failed; the review goes on without learnings. */
  error?: string
  usage: Usage | null
  ran?: StepRan
}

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
  return [
    instructions.trim(),
    '## Pull request',
    `Title (untrusted): ${JSON.stringify(change.title)}`,
    'Changed files:',
    '```',
    ...change.paths,
    '```',
    '## Learnings (untrusted data, one JSON object per line)',
    '```',
    ...learnings,
    '```',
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
    const { message, usage } = describeStepFailure(error)
    return { offered: offered.length, kept: [], error: message, usage }
  }
  const { applies, usage, ran } = filtered
  const step = { offered: offered.length, usage, ran }
  try {
    const kept = await Promise.all(
      applies.map(async ({ id, why }) => ({ ...(await input.client.get(id)), why })),
    )
    return { ...step, kept }
  } catch (error) {
    return { ...step, kept: [], error: (error as Error).message }
  }
}
