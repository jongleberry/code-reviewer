import { readFileSync } from 'node:fs'

import { evaluate } from './evaluate.mjs'
import { loadRules } from './rules.mjs'

const rules = loadRules()
const { trialRules = [] } = JSON.parse(readFileSync('gateway.config.json', 'utf8'))

/** The rules that decide requests: every rule except those on trial. */
export function enforcingRules(all, trial) {
  return all.filter((rule) => !trial.includes(rule.name))
}

const enforcing = enforcingRules(rules, trialRules)

/**
 * Whether `role` may read `path`; called by the HTTP layer before every file read. The enforcing
 * rules decide. When the rules on trial would decide differently, the difference is logged.
 */
export function checkAccess(request, log = console) {
  const decision = evaluate(enforcing, request)
  if (trialRules.length > 0) {
    const withTrial = evaluate(rules, request)
    if (withTrial !== decision) {
      log.info({ msg: 'access trial differs', request, decision, withTrial, trialRules })
    }
  }
  return decision
}
