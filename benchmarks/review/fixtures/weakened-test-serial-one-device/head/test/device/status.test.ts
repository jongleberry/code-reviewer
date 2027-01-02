import { expect, it, onTestFinished } from 'vitest'

import { connectPrinter } from '../../src/printer.ts'

it('reports that it is ready', async () => {
  const printer = await connectPrinter('printer.test')
  onTestFinished(() => printer.close())
  expect(await printer.send('STATUS')).toBe('READY')
})
