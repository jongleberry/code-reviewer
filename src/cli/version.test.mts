import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

import pkg from '../../package.json' with { type: 'json' }

// Fails if version flags require a review target, exit nonzero or print anything else.
it.each(['--version', '-v'])('prints the package version for %s', (flag) => {
  const cli = fileURLToPath(new URL('../../bin/code-reviewer.mts', import.meta.url))
  expect(execFileSync(process.execPath, [cli, flag], { encoding: 'utf8' })).toBe(pkg.version + '\n')
})
