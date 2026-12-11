import { evaluate } from './evaluate.mjs'
import { loadRules } from './rules.mjs'

const rules = loadRules()

/** Whether `role` may read `path`; called by the HTTP layer before every file read. */
export function checkAccess(request) {
  return evaluate(rules, request)
}
