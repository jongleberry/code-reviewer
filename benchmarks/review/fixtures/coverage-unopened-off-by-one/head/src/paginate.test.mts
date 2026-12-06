import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { clampPage, clampPageSize, countPages, pageNumbers, pageOffset } from './paginate.mts'

test('a page size is kept inside the supported range', () => {
  strictEqual(clampPageSize(0), 1)
  strictEqual(clampPageSize(500), 200)
  strictEqual(clampPageSize(Number.NaN), 20)
})

test('an empty list has one page', () => {
  strictEqual(countPages(0, 20), 1)
  strictEqual(countPages(41, 20), 3)
})

test('a page number is kept inside the pages that exist', () => {
  strictEqual(clampPage(9, 3), 3)
  strictEqual(clampPage(0, 3), 1)
  strictEqual(clampPage(Number.NaN, 3), 1)
})

test('the offset of a page is the rows before it', () => {
  strictEqual(pageOffset(3, 20), 40)
})

test('the footer numbers are centered and stay inside the pages', () => {
  deepStrictEqual(pageNumbers(1, 10, 5), [1, 2, 3, 4, 5])
  deepStrictEqual(pageNumbers(10, 10, 5), [6, 7, 8, 9, 10])
  deepStrictEqual(pageNumbers(1, 2, 5), [1, 2])
})
