import { failedOutput, type Transcript } from './transcript.mts'
import { ReviewError } from '../review/finding.mts'
import { ExecError, StallError } from '../review/benchmark/exec.mts'
import type { ModelUsage, Usage } from '../review/benchmark/usage.mts'
import { isObject, jsonEvents } from './json.mts'
import { usageLimitMessage, usageLimitOf } from './usage-limit.mts'

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** The final `result` event of a run, which carries `subtype`, cost, turns, and token counts. */
export function resultEvent(stdout: string | Transcript): Record<string, unknown> | undefined {
  let last
  for (const event of jsonEvents(stdout)) if (event.type === 'result') last = event
  return last
}

function parseModels(value: unknown): Record<string, ModelUsage> {
  if (!isObject(value) || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([model, entry]) =>
      isObject(entry)
        ? [
            [
              model,
              {
                inputTokens: count(entry.inputTokens),
                outputTokens: count(entry.outputTokens),
                cacheReadTokens: count(entry.cacheReadInputTokens),
                cacheCreationTokens: count(entry.cacheCreationInputTokens),
                costUsd: count(entry.costUSD),
              },
            ],
          ]
        : [],
    ),
  )
}

/** Reads usage from a result event, tolerating missing or malformed fields. */
export function parseUsage(event: Record<string, unknown> | undefined): Usage {
  const tokens = isObject(event?.usage) ? event.usage : {}
  return {
    costUsd: count(event?.total_cost_usd),
    turns: count(event?.num_turns),
    durationMs: count(event?.duration_ms),
    inputTokens: count(tokens.input_tokens),
    outputTokens: count(tokens.output_tokens),
    cacheReadTokens: count(tokens.cache_read_input_tokens),
    cacheCreationTokens: count(tokens.cache_creation_input_tokens),
    byModel: parseModels(event?.modelUsage),
  }
}

export class IncompleteRun extends ReviewError {
  readonly usage: Usage
  readonly commands: string[]

  constructor(
    what: string,
    usage: Usage,
    commands: string[] = [],
    reason = 'no answer after agent completion',
  ) {
    super(`${what} incomplete: ${reason}.`)
    this.usage = usage
    this.commands = commands
  }
}

/**
 * The message and usage to record for a failed run. A non-zero `claude` exit that still printed a
 * result event keeps that event's subtype, so `error_max_turns` is told apart from a crash.
 */
export function describeFailure(error: unknown): { message: string; usage: Usage | null } {
  if (error instanceof IncompleteRun) return { message: error.message, usage: error.usage }
  if (!(error instanceof ExecError)) {
    return { message: error instanceof Error ? error.message : String(error), usage: null }
  }
  const event = resultEvent(failedOutput(error))
  if (event === undefined) return { message: error.message, usage: null }
  // The exit text would carry the whole result event, and its subtype reads `success`.
  const limit = usageLimitOf(event)
  if (limit !== undefined) {
    const message = usageLimitMessage('claude', limit)
    return {
      message: error instanceof StallError ? `${error.message}\n${message}` : message,
      usage: parseUsage(event),
    }
  }
  const [first = '', ...rest] = error.message.split('\n')
  const subtype = typeof event.subtype === 'string' ? ` (${event.subtype})` : ''
  return { message: [`${first}${subtype}`, ...rest].join('\n'), usage: parseUsage(event) }
}
