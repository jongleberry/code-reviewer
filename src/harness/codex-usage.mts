import type { Usage } from '../review/benchmark/usage.mts'
import type { Transcript } from './transcript.mts'
import { isObject, jsonEvents } from './json.mts'

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0

/** Codex includes cache reads in input. The shared usage format tracks them separately. */
export function codexUsage(stdout: string | Transcript, model: string): Usage {
  const tokens: Record<string, unknown>[] = []
  let costUsd: number | null = 0
  for (const event of jsonEvents(stdout)) {
    if (event.type !== 'turn.completed') continue
    tokens.push(isObject(event.usage) ? event.usage : {})
    costUsd =
      costUsd !== null && typeof event.total_cost_usd === 'number'
        ? costUsd + event.total_cost_usd
        : null
  }
  const sum = (key: string) => tokens.reduce((total, entry) => total + count(entry[key]), 0)
  const reported = tokens.some((entry) => 'cache_write_input_tokens' in entry)
  const complete = (key: string) =>
    tokens.length > 0 && tokens.every((entry) => typeof entry[key] === 'number')
  const used = {
    inputTokens: complete('input_tokens')
      ? Math.max(0, sum('input_tokens') - sum('cached_input_tokens'))
      : null,
    outputTokens: complete('output_tokens') ? sum('output_tokens') : null,
    cacheReadTokens: sum('cached_input_tokens'),
    cacheCreationTokens: reported ? sum('cache_write_input_tokens') : null,
    costUsd: tokens.length > 0 ? costUsd : null,
  }
  return { ...used, turns: tokens.length, durationMs: null, byModel: { [model]: used } }
}
