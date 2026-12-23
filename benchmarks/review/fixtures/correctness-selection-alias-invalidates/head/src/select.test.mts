import { deepStrictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { selectTests } from './select.mts'

const trace = (name: string, source: string, otherReads = false) => ({
  test: name,
  fixtures: ['fixtures/catalog.json'],
  source,
  otherReads,
})

test('a test that reads an unrelated pointer is dropped', () => {
  const traces = [trace('price.test', "loadFixture('/plans/pro/price')")]
  deepStrictEqual(selectTests('fixtures/catalog.json', ['/plans/free/seats'], traces), [])
})

test('a call nested in another call is read, so an unrelated pointer drops the test', () => {
  const traces = [trace('nested.test', "strictEqual(loadFixture('/plans/pro/price'), 10)")]
  deepStrictEqual(selectTests('fixtures/catalog.json', ['/plans/free/seats'], traces), [])
  deepStrictEqual(selectTests('fixtures/catalog.json', ['/plans/pro'], traces), ['nested.test'])
})

test('a test that reads an overlapping pointer is kept', () => {
  const traces = [trace('price.test', "loadFixture('/plans/pro/price')")]
  deepStrictEqual(selectTests('fixtures/catalog.json', ['/plans/pro'], traces), ['price.test'])
})

test('a call with a variable pointer voids the proof, so the test is kept', () => {
  const traces = [trace('dynamic.test', 'loadFixture(id).size')]
  deepStrictEqual(selectTests('fixtures/catalog.json', ['/plans/free/seats'], traces), [
    'dynamic.test',
  ])
})

test('an alias or a bare reference to the loader voids the proof, so the test is kept', () => {
  const alias = [
    trace(
      'alias.test',
      "loadFixture('/plans/pro/price')\nconst get = loadFixture\nget('/plans/free/seats')",
    ),
  ]
  const bare = [trace('bare.test', "loadFixture('/plans/pro/price')\nhelper(loadFixture)")]
  const other = ['/plans/free/seats']
  deepStrictEqual(selectTests('fixtures/catalog.json', other, alias), ['alias.test'])
  deepStrictEqual(selectTests('fixtures/catalog.json', other, bare), ['bare.test'])
})

test('a read from another module voids the proof, so the test is kept', () => {
  const traces = [trace('helper.test', "loadFixture('/plans/pro/price')\nfreeSeats()", true)]
  deepStrictEqual(selectTests('fixtures/catalog.json', ['/plans/free/seats'], traces), [
    'helper.test',
  ])
})
