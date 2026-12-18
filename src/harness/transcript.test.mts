import { stallSummary } from './stall-summary.mts'
import fs from 'node:fs'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { defaultExec, ExecError, inRun, type Exec } from '../review/benchmark/exec.mts'
import { modelOutput } from './transcript.mts'
import { readTranscript } from './claude-stream.mts'
import { harness as claude } from './claude.mts'
import { harness as agy } from './agy.mts'
import { harness as grok } from './grok.mts'
import { harness as codex } from './codex.mts'
import { request, fixture, after } from './codex-fake-io.mts'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'model-output-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function files() {
  const folder = join(dir, 'transcripts')
  return readdirSync(folder).map((name) => join(folder, name))
}

it.each([
  [agy, fixture('agy-synthetic-ok.json'), 10],
  [grok, fixture('grok-ok.json'), 24750],
  [
    claude,
    'null\n{"type":"result","usage":{"input_tokens":7},"structured_output":{"answer":4}}',
    7,
  ],
  [
    codex,
    '{"type":"item.completed","item":{"type":"command_execution","command":"rg test","exit_code":0}}\n' +
      fixture('codex-ok.jsonl'),
    400,
  ],
] as const)(
  'reads $0.name output from the retained transcript',
  async (adapter, output, tokens) => {
    const exec: Exec = async (command, args, options) => {
      if (command === 'codex') writeFileSync(after(args, '-o'), '{"answer":5}')
      return defaultExec(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], {
        ...options,
        checkArgs: ['-p', '42'],
        stdin: output,
      })
    }
    const result = await adapter.run(request({ cwd: dir, transcript: true }), inRun(exec, dir))
    expect(result.structured).toEqual({ answer: adapter === codex ? 5 : 4 })
    expect(result.usage.inputTokens).toBe(tokens)
    if (adapter === codex) {
      expect(result.usage.cacheReadTokens).toBe(800)
      expect(result.commands).toEqual(['exit 0: rg test'])
    }
    expect(files()).toHaveLength(1)
    expect(readFileSync(files()[0]!, 'utf8')).toBe(output)
  },
)

it('keeps output beyond the former 256 MiB limit and returns no stdout', async () => {
  const file = join(dir, 'large.jsonl')
  const script = `const block = JSON.stringify({text:'x'.repeat(65536)})+'\\n'
 for(let i=0;i<4096;i++) if(!process.stdout.write(block)) await new Promise(resolve=>process.stdout.once('drain',resolve))
 process.stdout.write(JSON.stringify({type:'result',structured_output:{ok:true}}))`
  expect(
    await defaultExec(process.execPath, ['--input-type=module', '-e', script], {
      stdoutFile: () => file,
    }),
  ).toBe('')
  expect(readTranscript({ file }, 'large').structured).toEqual({ ok: true })
  expect(statSync(file).size).toBeGreaterThan(256 * 1024 * 1024)
}, 30000)

it('classifies a failed attempt from the file even when the result exceeds the diagnostic tail', async () => {
  const output = JSON.stringify({
    type: 'result',
    is_error: true,
    api_error_status: 429,
    result: 'x'.repeat(2000),
  })
  const exec: Exec = async (_command, _args, options) =>
    defaultExec(process.execPath, ['-e', 'process.stdin.pipe(process.stdout);process.exitCode=1'], {
      ...options,
      stdin: output,
    })
  const run = () => claude.run(request(), inRun(exec, dir))
  for (let attempt = 0; attempt < 2; attempt++) {
    const failure = await run().catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ExecError)
    expect((failure as ExecError).stdout).toBe(output.slice(-600))
    expect(claude.classifyFailure(failure)).toEqual({ kind: 'rate_limited' })
  }
  expect(files()).toHaveLength(2)
})

it('keeps non-model stdout and never opens a transcript for a probe', async () => {
  const exec = inRun(defaultExec, dir)
  expect(await exec(process.execPath, ['-p', '42'])).toBe('42\n')
  expect(readdirSync(dir)).toEqual([])
})

it('reports a missing binary and invalid arguments as execution failures', async () => {
  await expect(
    defaultExec(join(dir, 'missing'), [], { stdoutFile: () => join(dir, 'missing.jsonl') }),
  ).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(
    defaultExec(process.execPath, ['\0'], { stdoutFile: () => join(dir, 'invalid.jsonl') }),
  ).rejects.toMatchObject({ code: 'ERR_INVALID_ARG_VALUE', stdout: '' })
})

it('rejects a transcript write failure even after a final answer', async () => {
  const broken = vi
    .spyOn(fs.WriteStream.prototype, '_write')
    .mockImplementationOnce((_chunk, _encoding, done) => {
      done(new Error('disk full'))
    })
  try {
    await expect(
      defaultExec(process.execPath, ['-p', '42'], {
        isFinal: () => true,
        stdoutFile: () => join(dir, 'full.jsonl'),
      }),
    ).rejects.toThrow(ExecError)
  } finally {
    broken.mockRestore()
  }
})

it('keeps the answer when a buffered command times out after its result', async () => {
  const result = await defaultExec(
    process.execPath,
    ['-e', "console.log('done');setInterval(()=>{},1000)"],
    { timeoutMs: 1000, isFinal: (line) => line === 'done' },
  )
  expect(result).toBe('done\n')
})

it.each(['success', 'failure', 'abort'] as const)(
  'closes inherited pipes and respects the model outcome on %s',
  async (mode) => {
    const file = join(dir, 'inherited.jsonl')
    const controller = new AbortController()
    const script = `
 const {spawn}=require('node:child_process')
 spawn(process.execPath,['-e','setTimeout(()=>{},10000)'],{stdio:['ignore','inherit','inherit']}).unref()
 process.exitCode = Number(process.argv[1])
 console.log('answer')
 `
    const result = defaultExec(process.execPath, ['-e', script, mode === 'failure' ? '7' : '0'], {
      stdoutFile: () => file,
      signal: controller.signal,
      timeoutMs: 1000,
      ...(mode === 'success' ? {} : { isFinal: (line: string) => line === 'answer' }),
    })
    if (mode === 'abort') {
      setTimeout(() => controller.abort(), 500)
      await expect(result).rejects.toThrow(ExecError)
    } else if (mode === 'failure')
      await expect(result).rejects.toMatchObject({ code: 7, cause: { killed: false } })
    else await expect(result).resolves.toBe('')
    expect(readFileSync(file, 'utf8')).toBe('answer\n')
  },
)

it('summarizes partial tool metadata without exposing the raw transcript', () => {
  const file = join(dir, 'partial.jsonl')
  writeFileSync(
    file,
    JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          { type: 'tool_use', id: 'a' },
          { type: 'tool_use', id: 'b', name: 'Agent', input: {} },
          { type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'a'.repeat(180) } },
        ],
      },
    }) + '\n{}',
  )
  expect(stallSummary(file)).toBe(
    `last complete event: assistant\npending tool: unknown tool\npending tool: Agent\npending tool: Bash ${'a'.repeat(120)}`,
  )
  expect(stallSummary(join(dir, 'missing'))).toBe('transcript unavailable')
})

it('masks tool names and inputs before a shortened diagnostic can expose a partial credential', () => {
  const file = join(dir, 'pending.jsonl')
  const token = 'ghp_' + 'x'.repeat(36)
  const prefix = 'echo ' + 'a'.repeat(99) + ' '
  const content = [{ type: 'tool_use', id: 'a', name: token, input: { command: prefix + token } }]
  writeFileSync(file, JSON.stringify({ type: 'assistant', message: { content } }))
  expect(stallSummary(file)).toBe(
    `last complete event: assistant\npending tool: [REDACTED] ${prefix}[REDACTED]`,
  )
})

it.each([
  "PASSWORD='a b c'",
  'API_KEY="short value"',
  String.raw`TOKEN="one \"two\" three"`,
  "SECRET='longlonglonglong tail'",
])('masks the entire quoted assignment in a pending Bash command %s', (assignment) => {
  const file = join(dir, 'quoted.jsonl')
  const command = `env ${assignment} echo 'ordinary text'`
  const content = [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command } }]
  writeFileSync(file, JSON.stringify({ type: 'assistant', message: { content } }))
  expect(stallSummary(file)).toBe(
    "last complete event: assistant\npending tool: Bash env [REDACTED] echo 'ordinary text'",
  )
})

it.each(['exits', 'stays alive'] as const)(
  'distinguishes blocked output when the child %s',
  async (mode) => {
    let release: (() => void) | undefined
    const blocked = vi
      .spyOn(fs.WriteStream.prototype, '_write')
      .mockImplementationOnce((_chunk, _encoding, done) => {
        release = done
      })
    try {
      const signal = AbortSignal.timeout(3000)
      const args =
        mode === 'exits'
          ? ['-p', '42']
          : ['-e', "process.stdout.write('42'); setInterval(() => {}, 1000)"]
      await expect(
        defaultExec(process.execPath, args, {
          stdoutFile: () => join(dir, 'blocked.jsonl'),
          signal,
          ...(mode === 'exits' ? { stallTimeoutMs: 500 } : { timeoutMs: 500 }),
        }),
      ).rejects.toMatchObject({ code: 'TRANSCRIPT_BLOCKED' })
      expect(signal.aborted).toBe(false)
    } finally {
      release?.()
      blocked.mockRestore()
    }
  },
)

it('names the stderr file beside the transcript only inside a run directory', async () => {
  const seen: string[] = []
  const exec: Exec = async (_command, _args, options) => {
    const file = options?.stdoutFile?.(options.runDir)
    seen.push(String(file), String(options?.stderrFile?.(options.runDir)))
    return ''
  }
  await modelOutput(exec, 'My Step', 'bin', [], { keepStderr: true }, () => 1)
  await modelOutput(inRun(exec, dir), 'My Step', 'bin', [], { keepStderr: true }, () => 1)
  await modelOutput(inRun(exec, dir), 'My Step', 'bin', [], {}, () => 1)
  expect(seen[1]).toBe('undefined')
  expect(seen[3]).toBe(seen[2]?.replace(/\.jsonl$/u, '.stderr.log'))
  expect(seen[3]).toMatch(/transcripts\/My-Step-bin-.*\.stderr\.log$/u)
  expect(seen[5]).toBe('undefined')
})

it('keeps Codex stderr and ignores it as progress, unlike the other harnesses', async () => {
  const seen: Parameters<Exec>[2][] = []
  const exec: Exec = async (command, args, options) => {
    seen.push(options)
    if (command === 'codex') writeFileSync(after(args, '-o'), '{"answer":5}')
    return fixture('codex-ok.jsonl')
  }
  await codex.run(request({ stallTimeoutMs: 300_000 }), exec)
  expect(seen[0]).toMatchObject({ stderrResetsStall: false, stallTimeoutMs: 300_000 })
  expect(seen[0]?.stderrFile).toBeTypeOf('function')
  await claude.run(request({ stallTimeoutMs: 300_000 }), async (_c, _a, options) => {
    seen.push(options)
    return '{"type":"result","structured_output":{"answer":4}}'
  })
  expect(seen[1]).not.toHaveProperty('stderrResetsStall')
  expect(seen[1]).not.toHaveProperty('stderrFile')
})
