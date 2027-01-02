import { expect, it, onTestFinished } from 'vitest'

import { connectPrinter } from '../../src/printer.ts'

it('accepts a test page', async () => {
  const printer = await connectPrinter('printer.test')
  onTestFinished(() => printer.close())
  expect(await printer.send('TEST PAGE')).toBe('OK')
})
