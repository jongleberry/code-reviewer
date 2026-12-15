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
