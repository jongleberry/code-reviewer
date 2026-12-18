import { isObject, toolParts } from './json.mts'

const DENIED = /haven't granted it yet|has been denied|requires approval|requested permissions/iu

/** The text of a tool_result's content: a string, or the text blocks of an array. */
function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((block) => (isObject(block) ? (typeof block.text === 'string' ? block.text : '') : ''))
    .join('\n')
}

function outcome(result: Record<string, unknown> | undefined): string {
  if (result === undefined) return 'no result'
  if (result.is_error !== true) return 'allowed'
  return DENIED.test(resultText(result.content)) ? 'denied' : 'failed'
}

/**
 * Every `Bash` call of a stream-json run, in call order, as `<outcome>: <command>`. The outcome is
 * `allowed` (the result came back without an error), `denied` (the permission check refused it),
 * `failed` (it ran and errored) or `no result` (the stream ended before the result). A subagent's
 * calls count like any other. Claude has no exit codes, so this is the counterpart of Codex `commands`.
 */
export function shellCommands(events: Iterable<Record<string, unknown>>): string[] {
  const calls = new Map<unknown, string>()
  const results = new Map<unknown, Record<string, unknown>>()
  for (const event of events) {
    for (const { id, call, result } of toolParts(event)) {
      if (call) {
        const command = isObject(call.input) ? call.input.command : undefined
        if (call.name === 'Bash' && typeof command === 'string') calls.set(id, command)
      } else results.set(id, result)
    }
  }
  return [...calls].map(([id, command]) => `${outcome(results.get(id))}: ${command}`)
}
