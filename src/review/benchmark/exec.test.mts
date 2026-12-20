import { commandIdleDetector } from '../../harness/codex-stall.mts'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { harnessFailureKind } from '../../harness/failure-kind.mts'
import { ExecError, StallError, defaultExec } from './exec.mts'

describe('defaultExec', () => {
  it('runs the probe before the command and refuses a failed probe', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'exec-probe-'))
    try {
      const marker = join(dir, 'ran')
      const args = ['-e', "require('node:fs').writeFileSync(process.argv[1], 'ran')", marker]
      await expect(
        defaultExec('node', args, { checkArgs: ['-e', 'process.exitCode=1'], timeoutMs: 5000 }),
      ).rejects.toThrow(ExecError)
      expect(existsSync(marker)).toBe(false)
      expect(await defaultExec('node', args, { checkArgs: ['-p', '41'] })).toBe('')
      expect(existsSync(marker)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('resolves stdout and honors the working directory', async () => {
    const stdout = await defaultExec('node', ['-e', 'process.stdout.write(process.cwd())'], {
      cwd: tmpdir(),
    })
    expect(stdout.length).toBeGreaterThan(0)
    expect(await defaultExec('node', ['-e', 'process.stdout.write("hi")'])).toBe('hi')
  })

  it('closes the input of a child that reads it to the end', async () => {
    const read = 'process.stdin.resume().on("end", () => process.stdout.write("closed"))'
    expect(await defaultExec('node', ['-e', read], { timeoutMs: 20_000 })).toBe('closed')
  })

  it('sends the full prompt and closes stdin', async () => {
    const stdin = 'é'.repeat(100_000)
    expect(await defaultExec('node', ['-e', 'process.stdin.pipe(process.stdout)'], { stdin })).toBe(
      stdin,
    )
  })

  it('rejects an incomplete write even when the child exits successfully', async () => {
    const stdin = 'x'.repeat(4 * 1024 * 1024)
    await expect(defaultExec('node', ['-e', 'process.exit(0)'], { stdin })).rejects.toThrow(
      'failed to read stdin',
    )
  })

  it('adds env to the child only', async () => {
    const read = ['-e', 'process.stdout.write(process.env.EVIDENCE_TEST_VAR ?? "unset")']
    expect(await defaultExec('node', read, { env: { EVIDENCE_TEST_VAR: 'set' } })).toBe('set')
    expect(await defaultExec('node', read)).toBe('unset')
    expect(process.env.EVIDENCE_TEST_VAR).toBeUndefined()
  })

  it('kills a run when its signal aborts', async () => {
    const controller = new AbortController()
    const hang = defaultExec('node', ['-e', 'setTimeout(() => {}, 60000)'], {
      signal: controller.signal,
    })
    controller.abort()
    await expect(hang).rejects.toBeInstanceOf(ExecError)
  })

  it('kills a run that outlives its timeout and reports an ExecError', async () => {
    const hang = defaultExec('node', ['-e', 'setTimeout(() => {}, 60000)'], { timeoutMs: 100 })
    await expect(hang).rejects.toBeInstanceOf(ExecError)
  })
})

describe('defaultExec stall timeout', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('kills an idle child once the stall timeout passes and says it stalled', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const idle = defaultExec('node', ['-e', 'setInterval(() => {}, 1000)'], {
      stallTimeoutMs: 90_000,
    })
    const failure = idle.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(90_000)
    const error = (await failure) as ExecError
    expect(error).toBeInstanceOf(StallError)
    expect(error.message).toBe('node stalled: no output for 90 seconds')
    expect((error.cause as { killed?: boolean }).killed).toBe(true)
    expect(harnessFailureKind(error, { kind: 'other' })).toBe('timeout')
  })

  it('names the wait after a completed command when that is what stalled the child', async () => {
    const script =
      'process.stdout.write(\'{"type":"item.completed","item":{"type":"command_execution"}}\\n\');setInterval(() => {}, 1000)'
    const error = (await defaultExec('node', ['-e', script], {
      stallTimeoutMs: 600_000,
      stderrResetsStall: false,
      stallAfterCompleted: { ms: 1000, completed: commandIdleDetector() },
    }).catch((failure: unknown) => failure)) as ExecError
    expect(error).toBeInstanceOf(StallError)
    expect(error.message.split('\n')[0]).toBe(
      'node stalled: no output for 1 seconds after a completed command',
    )
  })

  it('lets a child that finishes before the stall timeout resolve', async () => {
    expect(
      await defaultExec('node', ['-e', 'process.stdout.write("done")'], { stallTimeoutMs: 90_000 }),
    ).toBe('done')
  })
})

describe('defaultExec stderr file', () => {
  const noisy =
    'process.stderr.write("a".repeat(1_500_000)); process.stderr.write("END"); process.stdout.write("ok")'
  let dir: string
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const setup = () => {
    dir = mkdtempSync(join(tmpdir(), 'exec-stderr-'))
    return { out: join(dir, 'out.jsonl'), err: join(dir, 'out.stderr.log') }
  }

  it('keeps only the last 1 MiB of stderr, even when the child fails', async () => {
    const { out, err } = setup()
    const run = defaultExec('node', ['-e', noisy + '; process.exitCode = 3'], {
      stdoutFile: () => out,
      stderrFile: () => err,
    })
    await expect(run).rejects.toBeInstanceOf(ExecError)
    const saved = readFileSync(err, 'utf8')
    expect(saved).toHaveLength(1024 * 1024)
    expect(saved.endsWith('END')).toBe(true)
  })

  it('counts bytes, not characters, and cuts on a character boundary', async () => {
    const { out, err } = setup()
    await defaultExec('node', ['-e', 'process.stderr.write("\\u00e9".repeat(550000) + "END")'], {
      stdoutFile: () => out,
      stderrFile: () => err,
    })
    const bytes = readFileSync(err)
    expect(bytes.length).toBeLessThanOrEqual(1024 * 1024)
    expect(bytes.length).toBeGreaterThan(1024 * 1024 - 4)
    expect(bytes.toString('utf8')).not.toContain('\ufffd')
    expect(bytes.toString('utf8').endsWith('END')).toBe(true)
  })

  it('writes nothing for a child without stderr', async () => {
    const { out, err } = setup()
    await defaultExec('node', ['-e', 'process.stdout.write("ok")'], {
      stdoutFile: () => out,
      stderrFile: () => err,
    })
    expect(existsSync(err)).toBe(false)
  })

  it('does not fail the step when the file cannot be written', async () => {
    const { out } = setup()
    await defaultExec('node', ['-e', noisy], {
      stdoutFile: () => out,
      stderrFile: () => join(dir, 'missing', 'out.stderr.log'),
    })
  })

  it('saves nothing without a stdout file or when no path is given', async () => {
    const { out, err } = setup()
    await defaultExec('node', ['-e', noisy], { stderrFile: () => err })
    await defaultExec('node', ['-e', noisy], { stdoutFile: () => out, stderrFile: () => undefined })
    expect(existsSync(err)).toBe(false)
  })
})
