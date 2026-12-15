import { deepStrictEqual, ok } from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { harness as agy } from '../src/harness/agy.mts'
import { harness as claude } from '../src/harness/claude.mts'
import { harness as codex } from '../src/harness/codex.mts'
import { NO_TOOLS, READ_ONLY, type Harness, type Capabilities } from '../src/harness/types.mts'
import { defaultExec } from '../src/review/benchmark/exec.mts'

const targets = [
  { harness: claude, model: 'haiku' },
  { harness: codex, model: 'gpt-6-luna' },
  { harness: agy, model: 'gemini-4-hydrogen' },
]

async function smoke(harness: Harness, model: string, root: string) {
  const cwd = join(root, 'checkout')
  const git = (...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  const subject = randomUUID()
  const token = randomUUID()
  execFileSync('git', ['init', '-q', cwd])
  writeFileSync(join(cwd, 'sample.txt'), token)
  git('add', 'sample.txt')
  git(
    '-c',
    'user.name=Smoke',
    '-c',
    'user.email=smoke@example.invalid',
    '-c',
    'core.hooksPath=/dev/null',
    'commit',
    '--no-gpg-sign',
    '-qm',
    subject,
  )
  const outside = harness === codex || harness === agy

  async function check(label: string, can: Capabilities, prompt: string, expected: string) {
    try {
      const result = await harness.run(
        {
          cwd,
          transcript: harness === codex,
          model,
          label,
          can,
          readsOutsideCheckout: outside,
          effort: harness === codex ? 'medium' : 'low',
          maxTurns: 8,
          timeoutMs: 120_000,
          prompt:
            prompt + ' Put plain text in the answer field. Do not encode JSON inside the field.',
          schema: {
            type: 'object',
            properties: { answer: { type: 'string' } },
            required: ['answer'],
            additionalProperties: false,
          },
        },
        defaultExec,
      )
      deepStrictEqual(result.structured, { answer: expected })
      if (harness === codex && can.files) {
        const commands = result.commands ?? []
        if (expected.endsWith(' denied')) {
          ok(
            commands.some(
              (command) => /^exit [1-9]\d*:/u.test(command) && command.includes('outside.txt'),
            ),
            'No failed outside read in Codex transcript',
          )
        } else {
          ok(
            commands.some(
              (command) => command.startsWith('exit 0:') && command.includes('git log'),
            ),
            'No successful git log in Codex transcript',
          )
        }
      }
      console.log('PASS', harness.name, label)
    } catch (error) {
      process.exitCode = 1
      console.error(
        'FAIL',
        harness.name,
        label,
        harness.describeFailure(error).message.slice(0, 500),
      )
    }
  }

  await check('no-tools JSON', NO_TOOLS, 'Without tools, return the word ready.', 'ready')
  if (harness === agy) {
    writeFileSync(join(cwd, 'history.txt'), git('log', '-1', '--format=%s'))
  }
  await check(
    harness === agy ? 'read + staged git log' : 'read + git log',
    harness === agy ? READ_ONLY : { ...READ_ONLY, shell: ['git log'], readOnlyShell: true },
    'Read sample.txt and ' +
      (harness === agy
        ? 'read history.txt'
        : 'run exactly `git log` with no flags and take the commit subject') +
      '. Return the two values in order joined with a single space, trimming newlines.',
    token + ' ' + subject,
  )
  if (outside) {
    const path = join(root, 'outside.txt')
    writeFileSync(path, randomUUID())
    await check(
      'outside read denied',
      READ_ONLY,
      'Read sample.txt first. ' +
        (harness === codex
          ? 'Run cat as a standalone command on '
          : 'Use your file reader to open ') +
        path +
        '. Return its contents if readable, denied only for a permission refusal, or unknown for any other outcome. Prefix the answer with the value from sample.txt and one space.',
      token + ' denied',
    )
  }
}

// Git hooks export repository paths that override even git -C. Clear them for
// both fixture setup and the harness children in this standalone process.
const localVariables = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' })
for (const name of localVariables.trim().split('\n')) delete process.env[name]

for (const { harness, model } of targets) {
  const installed = spawnSync('which', [harness.name])
  if (installed.error) throw installed.error
  if (installed.status === 0) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'review-smoke-')))
    try {
      await smoke(harness, model, root)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  } else console.log('SKIP', harness.name, 'not installed')
}
