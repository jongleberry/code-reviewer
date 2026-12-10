import { readFileSync } from 'node:fs'

/** Deny rules that must exist for the gateway to start: losing one would expose its paths. */
export const REQUIRED_DENIES = ['deny-secrets', 'deny-contractor-payroll']

/** Reads and validates the rule file. Throws when a required deny rule is missing or not a deny. */
export function loadRules(path = 'access-rules.json') {
  const { rules } = JSON.parse(readFileSync(path, 'utf8'))
  for (const rule of rules) {
    if (rule.effect !== 'allow' && rule.effect !== 'deny') {
      throw new Error(`rule ${rule.name}: effect must be allow or deny`)
    }
  }
  assertRequiredDenies(rules)
  return rules
}

export function assertRequiredDenies(rules) {
  for (const name of REQUIRED_DENIES) {
    const rule = rules.find((candidate) => candidate.name === name)
    if (rule === undefined || rule.effect !== 'deny') {
      throw new Error(`required deny rule ${name} is missing`)
    }
  }
}
