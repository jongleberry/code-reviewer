import { expect, it } from 'vitest'

import { exportReport } from '../src/export-report.ts'

it('uploads the orders', async () => {
  const uploads: string[] = []
  await exportReport([['order-1', '20']], async (file) => {
    uploads.push(file.toString('utf8'))
  })
  expect(uploads).toEqual(['order-1,20\n'])
})
