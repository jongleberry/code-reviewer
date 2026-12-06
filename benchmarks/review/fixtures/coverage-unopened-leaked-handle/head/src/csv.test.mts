import { strictEqual, throws } from 'node:assert/strict'
import { test } from 'node:test'

import { toCsvLine } from './csv.mts'

test('a note is quoted and its quotes doubled', () => {
  strictEqual(toCsvLine({ id: 'a1', amount: 12.5, note: 'say "hi"' }), 'a1,12.5,"say ""hi"""')
})

test('a row without a finite amount is rejected', () => {
  throws(() => toCsvLine({ id: 'a2', amount: Number.NaN, note: '' }), RangeError)
})
