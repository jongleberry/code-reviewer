import { isObject } from './json.mts'

/** Whether one stdout line is Codex reporting a finished command: the model's next event should follow within seconds. */
export function isCompletedCommand(line: string): boolean {
  if (!line.includes('command_execution')) return false
  try {
    const event: unknown = JSON.parse(line)
    return (
      isObject(event) &&
      event.type === 'item.completed' &&
      isObject(event.item) &&
      event.item.type === 'command_execution'
    )
  } catch {
    return false
  }
}
