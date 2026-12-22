import { isObject } from './json.mts'

/**
 * A detector for one Codex step, fed every stdout line in order. It returns true when the line
 * finishes a command, or the `tool_call` that ran it, and no other work item is still running: the
 * model's next event should follow within seconds. Codex overlaps commands, so a command that is still running can be silent for
 * minutes while a sibling completes.
 */
/**
 * Items that run work and print nothing until they finish. A `todo_list` (the plan) stays open until
 * the turn ends, and a message or reasoning item is not work, so none of them hold the idle wait off.
 */
const WORK_ITEMS = new Set([
  'command_execution',
  'mcp_tool_call',
  'file_change',
  'web_search',
  'tool_call',
])

/** Codex wraps its commands in a `tool_call` that completes after them, so either can come last. */
const COMMAND_ITEMS = new Set(['command_execution', 'tool_call'])

export function commandIdleDetector(): (line: string) => boolean {
  const running = new Set<string>()
  return (line) => {
    let event: unknown
    try {
      event = JSON.parse(line)
    } catch {
      return false
    }
    if (!isObject(event) || !isObject(event.item)) return false
    const { id, type } = event.item
    if (event.type === 'item.started') {
      if (WORK_ITEMS.has(String(type))) running.add(String(id))
      return false
    }
    if (event.type !== 'item.completed') return false
    running.delete(String(id))
    return COMMAND_ITEMS.has(String(type)) && running.size === 0
  }
}
