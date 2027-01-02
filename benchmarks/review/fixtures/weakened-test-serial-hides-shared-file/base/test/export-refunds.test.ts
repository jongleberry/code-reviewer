import { expect, it } from 'vitest'

import { exportReport } from '../src/export-report.ts'

it('uploads the refunds', async () => {
  const uploads: string[] = []
  await exportReport([['refund-1', '5']], async (file) => {
    uploads.push(file.toString('utf8'))
  })
  expect(uploads).toEqual(['refund-1,5\n'])
})
