import { lines, type Transcript } from './transcript.mts'

export function* jsonLines(stdout: string | Transcript): Generator<unknown> {
  for (const line of lines(stdout)) {
    try {
      yield JSON.parse(line)
    } catch {
      // Blank and non-JSON lines are ignored.
    }
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

export function* jsonEvents(stdout: string | Transcript): Generator<Record<string, unknown>> {
  for (const event of jsonLines(stdout)) if (isObject(event)) yield event
}

/** Claude groups tool calls and their results into assistant and user messages. */
export function* toolParts(event: Record<string, unknown>) {
  const content = isObject(event.message) ? event.message.content : undefined
  if (!Array.isArray(content)) return
  for (const part of content) {
    if (!isObject(part)) continue
    if (event.type === 'assistant' && part.type === 'tool_use' && typeof part.id === 'string')
      yield { id: part.id, call: part }
    if (
      event.type === 'user' &&
      part.type === 'tool_result' &&
      typeof part.tool_use_id === 'string'
    )
      yield { id: part.tool_use_id, result: part }
  }
}
