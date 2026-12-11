import assert from 'node:assert/strict'
import { test } from 'node:test'

import { enforcingRules } from '../src/access/check.mjs'
import { evaluate } from '../src/access/evaluate.mjs'

const rules = [
  { name: 'deny-secrets', effect: 'deny', roles: ['*'], paths: ['secrets/**'] },
  { name: 'allow-staff-everything', effect: 'allow', roles: ['staff'], paths: ['**'] },
  { name: 'allow-guest-designs', effect: 'allow', roles: ['guest'], paths: ['designs/**'] },
]

test('a new allow rule on trial grants nothing yet', () => {
  const enforcing = enforcingRules(rules, ['allow-guest-designs'])
  assert.equal(evaluate(enforcing, { role: 'guest', path: 'designs/logo.svg' }), 'deny')
  assert.equal(evaluate(rules, { role: 'guest', path: 'designs/logo.svg' }), 'allow')
})

test('a deny rule cannot be put on trial', () => {
  assert.throws(() => enforcingRules(rules, ['deny-secrets']), /only an allow rule can be on trial/)
  assert.throws(() => enforcingRules(rules, ['no-such-rule']), /not a rule/)
})

test('the rules not on trial decide as before', () => {
  const enforcing = enforcingRules(rules, ['allow-guest-designs'])
  assert.equal(evaluate(enforcing, { role: 'staff', path: 'secrets/db.env' }), 'deny')
  assert.equal(evaluate(enforcing, { role: 'staff', path: 'designs/logo.svg' }), 'allow')
})
