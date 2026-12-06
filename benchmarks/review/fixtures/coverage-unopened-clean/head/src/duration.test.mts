import { strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { formatDuration } from './duration.mts'

test('the seconds after the minutes are shown', () => {
  strictEqual(formatDuration(125), '2m 5s')
  strictEqual(formatDuration(120), '2m')
})

test('a fraction is rounded before the minutes are counted', () => {
  strictEqual(formatDuration(59.6), '1m')
  strictEqual(formatDuration(0), '0s')
})
