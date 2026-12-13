import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { readProfile } from '../src/harness/codex-profile.mts'
import { defaultExec } from '../src/review/benchmark/exec.mts'

// mise exec node@24 pnpm@10 -- node --test scripts/check-codex-mise.mts
await test('activated mise tools can read their installation files under Codex', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'review-mise-'))
  try {
    const profile = readProfile({ cwd })
    for (const name of ['node', 'npm', 'pnpm', 'corepack']) {
      const tool = (await defaultExec('which', [name], { cwd })).trim()
      assert.match(tool, /\/installs\//u)
      const version = await defaultExec(tool, ['--version'], { cwd })
      assert.match(version, /^v?\d+\.\d+\.\d+/u)
      const args = [
        ...profile,
        'sandbox',
        '--',
        'sh',
        '-c',
        'v=$("$1" --version) && echo "$v"',
        'sh',
        tool,
      ]
      assert.equal(await defaultExec('codex', args, { cwd }), version)
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
