import { readFileSync, writeFileSync } from 'node:fs'
import { vi } from 'vitest'

import type { Exec } from '../review/benchmark/exec.mts'
import { READ_ONLY, type HarnessRun } from './types.mts'

export const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
export const request = (overrides: Partial<HarnessRun> = {}): HarnessRun => ({
  prompt: 'P',
  env: { PATH: '/usr/bin:/bin' },
  label: 'Step',
  model: 'gpt-x',
  maxTurns: 4,
  schema: { type: 'object' },
  can: READ_ONLY,
  readsOutsideCheckout: true,
  ...overrides,
})
export const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1] ?? ''

/** A fake `codex exec` that writes `answer` to the `-o` file and prints `stdout`. */
export const fakeExec = (answer: string | undefined, stdout = fixture('codex-ok.jsonl')) =>
  vi.fn(async (_command: string, args: string[], _options?: Parameters<Exec>[2]) => {
    if (answer !== undefined) writeFileSync(after(args, '-o'), answer)
    return stdout
  })
