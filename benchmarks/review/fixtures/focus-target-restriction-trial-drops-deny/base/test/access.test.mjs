import assert from 'node:assert/strict'
import { test } from 'node:test'

import { evaluate } from '../src/access/evaluate.mjs'
import { loadRules } from '../src/access/rules.mjs'

const rules = loadRules()

test('a deny rule wins over a broader allow', () => {
  assert.equal(evaluate(rules, { role: 'contractor', path: 'payroll/2026-11.csv' }), 'deny')
  assert.equal(evaluate(rules, { role: 'staff', path: 'secrets/db.env' }), 'deny')
})

test('staff and contractors read everything else', () => {
  assert.equal(evaluate(rules, { role: 'contractor', path: 'designs/logo.svg' }), 'allow')
})

test('anyone reads public docs, and nothing else', () => {
  assert.equal(evaluate(rules, { role: 'guest', path: 'docs/public/faq.md' }), 'allow')
  assert.equal(evaluate(rules, { role: 'guest', path: 'designs/logo.svg' }), 'deny')
})
