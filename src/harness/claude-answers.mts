import { isDeepStrictEqual } from 'node:util'

import { isObject, toolParts } from './json.mts'

export const DISAGREEMENT = 'StructuredOutput was called more than once with different answers'

/**
 * Whether the top-level `StructuredOutput` calls of a run disagree. Claude Code reports only the
 * last call as `structured_output`, so a later empty call would replace the findings of an earlier
 * one. Calls are counted once per tool_use id, and a subagent's calls are ignored.
 */
export function answersDisagree(events: Iterable<Record<string, unknown>>): boolean {
  const inputs = new Map<string, unknown>()
  for (const event of events) {
    if (event.parent_tool_use_id != null) continue
    for (const { id, call } of toolParts(event)) {
      if (call?.name === 'StructuredOutput' && isObject(call)) inputs.set(id, call.input)
    }
  }
  const [first, ...later] = inputs.values()
  return later.some((input) => !isDeepStrictEqual(input, first))
}
