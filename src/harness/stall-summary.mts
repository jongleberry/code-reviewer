import { maskSecrets } from '../review/secrets.mts'
import { isObject, jsonEvents, toolParts } from './json.mts'

// Mask the entire quoted value before the general detector can replace just its first word.
const QUOTED_CREDENTIAL =
  /(?:api[_-]?key|password|secret|token)["'`]?\s*[:=]\s*(?:'[^']*'|"(?:[^"\\]|\\[\s\S])*")/giu

function short(value: string): string {
  return maskSecrets(value.replace(QUOTED_CREDENTIAL, '[REDACTED]'))
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 120)
}

function pendingTool(call: Record<string, unknown>): string {
  const name = typeof call.name === 'string' ? short(call.name) : 'unknown tool'
  const input = call.input
  if (!isObject(input)) return name
  const detail = [
    input.command,
    input.file_path,
    input.path,
    input.url,
    input.description,
    input.pattern,
    input.skill,
    input.prompt,
  ].find((value) => typeof value === 'string')
  return detail ? `${name} ${short(detail)}` : name
}

/** Scan in order so even a call far before the final event can still be outstanding. */
export function stallSummary(file: string): string {
  const pending = new Map<string, string>()
  let last = 'none'
  try {
    for (const event of jsonEvents({ file })) {
      if (typeof event.type !== 'string') continue
      last = short(event.type)
      if (event.api_error === 'usage_limit_reached') last += ' (usage_limit_reached)'
      for (const { id, call } of toolParts(event)) {
        if (call) pending.set(id, pendingTool(call))
        else pending.delete(id)
      }
    }
  } catch {
    return 'transcript unavailable'
  }
  return [
    `last complete event: ${last}`,
    ...[...pending.values()].map((tool) => `pending tool: ${tool}`),
  ].join('\n')
}
