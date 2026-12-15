import type { Usage } from '../review/benchmark/usage.mts'
import type { Transcript } from './transcript.mts'
import { isObject, jsonEvents } from './json.mts'
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0

/** Usage summed over every `turn.completed` event; a turn is one such event. Codex reports no cost. */
export function codexUsage(stdout: string | Transcript, model: string): Usage {
  const tokens: Record<string, unknown>[] = []
  for (const event of jsonEvents(stdout))
    if (event.type === 'turn.completed') tokens.push(isObject(event.usage) ? event.usage : {})
  const sum = (key: string) => tokens.reduce((total, entry) => total + count(entry[key]), 0)
  const reported = tokens.some((entry) => 'cache_write_input_tokens' in entry)
  const used = {
    inputTokens: sum('input_tokens'),
    outputTokens: sum('output_tokens'),
    cacheReadTokens: sum('cached_input_tokens'),
    cacheCreationTokens: reported ? sum('cache_write_input_tokens') : null,
    costUsd: null,
  }
  return { ...used, turns: tokens.length, durationMs: null, byModel: { [model]: used } }
}
