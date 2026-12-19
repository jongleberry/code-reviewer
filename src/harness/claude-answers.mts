import { isDeepStrictEqual } from 'node:util'

import { isObject, toolParts } from './json.mts'

export const DISAGREEMENT = 'StructuredOutput was called more than once with different answers'

/**
 * Tracks the top-level `StructuredOutput` calls that counted toward a run's answer. Claude Code
 * reports only the last call as `structured_output`, so a later empty call would replace the
 * findings of an earlier one. A call counts once per tool_use id. A call whose tool_result is an
 * error (a schema rejection the model then corrected) does not count, and neither does a call made
 * while a background agent was pending: `readStream` discards that answer and takes the later one.
 */
export function answerCalls() {
  const inputs = new Map<string, unknown>()
  return {
    observe(event: Record<string, unknown>, settled: boolean) {
      if (!settled) inputs.clear()
      else if (event.parent_tool_use_id == null) {
        for (const { id, call, result } of toolParts(event)) {
          if (result?.is_error === true) inputs.delete(id)
          else if (call?.name === 'StructuredOutput' && isObject(call)) inputs.set(id, call.input)
        }
      }
    },
    disagree() {
      const [first, ...later] = inputs.values()
      return later.some((input) => !isDeepStrictEqual(input, first))
    },
  }
}
