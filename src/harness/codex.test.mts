import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { ExecError } from '../review/benchmark/exec.mts'
import { ReviewError } from '../review/finding.mts'
import { codexTools } from './codex-output.mts'
import { runStep } from './runner.mts'
import { harness } from './codex.mts'
import { NO_TOOLS, READ_ONLY } from './types.mts'
import { after, fakeExec, fixture, request } from './codex-fake-io.mts'

describe('codex harness run', () => {
  it('runs a read-only step with exactly these arguments', async () => {
    const exec = fakeExec('{"answer":4}')
    await harness.run(request(), exec)
    const [command, args = [], options] = exec.mock.calls[0] ?? []
    expect(command).toBe('codex')
    expect(options).toMatchObject({
      checkArgs: expect.arrayContaining(['sandbox', after(args, '--output-schema')]),
    })
    const schema = after(args, '--output-schema')
    const state = options?.env?.MISE_STATE_DIR
    expect(state).toMatch(/codex-step-[^/]+\/mise-/u)
    const profile = args.find((arg) => arg.startsWith('permissions.reviewer.filesystem='))
    expect(profile).toContain(JSON.stringify(state) + '="write"')
    expect(options?.checkArgs).toContain(profile)
    const last = after(args, '-o')
    expect(args).toStrictEqual([
      'exec',
      '-m',
      'gpt-x',
      '-c',
      'default_permissions="reviewer"',
      '-c',
      expect.stringContaining('permissions.reviewer.filesystem={":minimal"="read"'),
      '-c',
      'permissions.reviewer.network.enabled=false',
      '-c',
      'approval_policy="never"',
      '--json',
      '--ephemeral',
      '--ignore-user-config',
      '--ignore-rules',
      '--skip-git-repo-check',
      '--disable',
      'plugins',
      '-c',
      'skills.bundled.enabled=false',
      '--output-schema',
      schema,
      '-o',
      last,
      '-c',
      'web_search="disabled"',
      '-c',
      'project_doc_max_bytes=0',
      '-c',
      'allow_login_shell=false',
      '-c',
      'shell_environment_policy.exclude=["BASH_ENV"]',
      '-c',
      `developer_instructions=${JSON.stringify('For each command, set max_output_tokens to 25000 on exec_command and write_stdin. When using functions.exec, start each call with // @exec: {"max_output_tokens":32768} on its own line. Make one functions.exec call per file or file-part you read: one command reads one file or one part of a file, and never read several files or parts in one call. Small commands that are not file reads, such as grep or git log, may share a call.')}`,
      '-c',
      'tool_output_token_limit=32768',
      '--',
      'P',
    ])
  })

  it('keeps the shared temp directory out of no-tools steps', async () => {
    const exec = fakeExec('{}')
    await harness.run(request({ can: NO_TOOLS, cwd: tmpdir(), addDirs: ['/unused'] }), exec)
    const [, args, options] = exec.mock.calls[0] ?? []
    expect(options).toMatchObject({ cwd: expect.stringContaining('empty-') })
    expect(args?.join(' ')).not.toContain(JSON.stringify(tmpdir()) + '="read"')
    expect(args?.join(' ')).not.toContain('/unused')
    expect(args?.join(' ')).not.toContain('="write"')
  })
  it('writes the schema for the run and removes its files afterward', async () => {
    let schemaFile = ''
    let schemaText = ''
    const exec = vi.fn(async (_c: string, args: string[]) => {
      schemaFile = after(args, '--output-schema')
      schemaText = readFileSync(schemaFile, 'utf8')
      writeFileSync(after(args, '-o'), '{"answer":4}')
      return fixture('codex-ok.jsonl')
    })
    await harness.run(request({ schema: { type: 'object', required: ['answer'] } }), exec)
    expect(JSON.parse(schemaText)).toStrictEqual({ type: 'object', required: ['answer'] })
    expect(existsSync(schemaFile)).toBe(false)
  })

  it('removes its files when the run fails', async () => {
    let schemaFile = ''
    const exec = vi.fn(async (_c: string, args: string[]) => {
      schemaFile = after(args, '--output-schema')
      throw new Error('boom')
    })
    await expect(harness.run(request(), exec)).rejects.toThrow('boom')
    expect(existsSync(schemaFile)).toBe(false)
  })

  it('passes effort, cwd, timeout and env, and never add-dirs', async () => {
    const exec = fakeExec('{"answer":4}')
    await harness.run(
      request({
        effort: 'low',
        addDirs: ['/a'],
        cwd: '/tree',
        timeoutMs: 5000,
        env: { TOKEN: 't' },
        maxTurns: 9,
        can: { ...READ_ONLY, skills: true, explorer: true },
        settings: {},
        transcript: true,
      }),
      exec,
    )
    const [, args = [], options] = exec.mock.calls[0] ?? []
    expect(args.slice(-4)).toStrictEqual(['-c', 'model_reasoning_effort="low"', '--', 'P'])
    expect(args).not.toContain('--add-dir')
    expect(options).toMatchObject({ cwd: '/tree', timeoutMs: 5000, env: { TOKEN: 't' } })
  })

  it('never passes an approval or sandbox bypass', async () => {
    const exec = fakeExec('{"answer":4}')
    await harness.run(request(), exec)
    const args = exec.mock.calls[0]?.[1] ?? []
    expect(args.filter((arg) => /bypass|approve|danger|workspace-write/u.test(arg))).toStrictEqual(
      [],
    )
  })

  it.each([
    ['reads-outside', { readsOutsideCheckout: false }, 'reads outside the checkout'],
    ['no-tools', { can: NO_TOOLS, readsOutsideCheckout: false }, 'reads outside the checkout'],
    ['shell', { can: { ...READ_ONLY, shell: ['git log'] } }, 'shell prefixes'],
    ['web', { can: { ...READ_ONLY, web: ['a.test'] } }, 'web hosts'],
  ])('refuses %s before running anything', async (_name, overrides, what) => {
    const exec = fakeExec('{}')
    const run = harness.run(request(overrides), exec)
    await expect(run).rejects.toThrow(`codex cannot confine: ${what}`)
    expect(exec).not.toHaveBeenCalled()
  })

  it('parses the final message and sums usage over turns', async () => {
    const result = await harness.run(request(), fakeExec('{"answer":4}'))
    expect(result.structured).toStrictEqual({ answer: 4 })
    expect(result.skills).toStrictEqual([])
    expect(result.reportedUsage).toStrictEqual(result.usage)
    const used = {
      inputTokens: 400,
      outputTokens: 30,
      cacheReadTokens: 800,
      cacheCreationTokens: 50,
      costUsd: null,
    }
    expect(result.usage).toStrictEqual({
      ...used,
      turns: 1,
      durationMs: null,
      byModel: { 'gpt-x': used },
    })
  })

  it('keeps missing usage unknown on a completed turn', async () => {
    const result = await harness.run(
      request(),
      fakeExec('{"a":1}', 'not json\n{"type":"turn.completed","usage":3}\n[1]'),
    )
    expect(result.usage.turns).toBe(1)
    expect(result.usage.inputTokens).toBeNull()
  })

  it.each([undefined, '', 'not json'])('rejects an unparseable final message %j', async (text) => {
    await expect(harness.run(request(), fakeExec(text))).rejects.toThrow(ReviewError)
  })

  it('treats an error event followed by a completed turn as a success', async () => {
    const stdout = `${fixture('codex-error.jsonl')}${fixture('codex-ok.jsonl')}`
    const result = await harness.run(request(), fakeExec('{"answer":4}', stdout))
    expect(result.structured).toStrictEqual({ answer: 4 })
  })

  it('writes a strict schema and drops the nulls it forced on optional properties', async () => {
    let written: unknown
    const exec = vi.fn(async (_c: string, args: string[]) => {
      written = JSON.parse(readFileSync(after(args, '--output-schema'), 'utf8'))
      writeFileSync(after(args, '-o'), '{"a":1,"b":null}')
      return fixture('codex-ok.jsonl')
    })
    const schema = { type: 'object', required: ['a'], properties: { a: {}, b: { type: 'string' } } }
    const result = await harness.run(request({ schema }), exec)
    expect(written).toMatchObject({ required: ['a', 'b'], additionalProperties: false })
    expect(result.structured).toStrictEqual({ a: 1 })
  })

  it('keeps the usage of a completed turn when the answer is rejected', async () => {
    const run = harness.run(request(), fakeExec('not json'))
    await expect(run).rejects.toBeInstanceOf(ReviewError)
    const error = await run.catch((caught: unknown) => caught)
    expect(harness.describeFailure(error).usage).toMatchObject({ turns: 1, inputTokens: 400 })
  })

  it('has no usage to keep when no turn completed', async () => {
    const run = harness.run(request(), fakeExec(undefined, fixture('codex-error.jsonl')))
    const error = await run.catch((caught: unknown) => caught)
    expect(harness.describeFailure(error)).toMatchObject({ usage: null })
  })

  it('rejects an error event printed with a zero exit', async () => {
    await expect(
      harness.run(request(), fakeExec('{"a":1}', fixture('codex-error.jsonl'))),
    ).rejects.toThrow(ReviewError)
  })
})

describe('codex classifyFailure', () => {
  it('waits out nothing for a usage limit but moves on, with a long retry-after', () => {
    const limited = new ExecError('codex exited with 1\nYou have hit your usage limit', 1, '', null)
    expect(harness.classifyFailure(limited)).toStrictEqual({
      kind: 'rate_limited',
      retryAfterSeconds: 3600,
    })
  })

  it('classifies a login problem as auth', () => {
    expect(harness.classifyFailure(new Error('Not logged in'))).toStrictEqual({ kind: 'auth' })
  })

  it.each([new Error('boom'), 'text'])('leaves %j as other', (error) => {
    expect(harness.classifyFailure(error)).toStrictEqual({ kind: 'other' })
  })

  describe('commands', () => {
    const command = (cmd: string, code: number, output: string) =>
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'i',
          type: 'command_execution',
          command: cmd,
          aggregated_output: output,
          exit_code: code,
        },
      })
    const stdout = [
      command('/bin/bash -lc "sed -n 1,9p src/a.ts"', 0, 'x'),
      command("/bin/bash -lc 'rg -n foo src'", 0, 'src/a.ts:1:foo'),
      command('/bin/bash -lc "sed -n 1,9p src/a.ts"', 0, 'x'),
      command('/bin/bash -lc "git show main:src/a.ts"', 128, 'fatal: not a git repository'),
      fixture('codex-ok.jsonl'),
    ].join('\n')

    it.each([40_000, 43_856, 300_001])(
      'keeps a %i-byte review context with rule excerpts on disk',
      async (size) => {
        const dir = mkdtempSync(join(tmpdir(), 'context-'))
        try {
          const contextFile = join(dir, 'review-context.md')
          const text = 'é'.repeat(Math.floor(size / 2)) + 'x'.repeat(size % 2)
          writeFileSync(contextFile, text)
          const exec = fakeExec('{"answer":4}', command(`cat ${contextFile}`, 0, text))
          const result = await harness.run(
            request({ transcript: true, addDirs: [dir], contextFile }),
            exec,
          )
          const [, args = [], options] = exec.mock.calls[0] ?? []
          const warn = size > 40_000
          if (warn) {
            expect(options?.stdin).toContain(contextFile)
            expect(options?.stdin).not.toContain(text)
          } else {
            expect(args.at(-1)).toBe('P')
            expect(options).not.toHaveProperty('stdin')
          }
          expect(result.commandOutputBytes).toEqual([size])
          expect(result.truncatedReviewInput === true).toBe(warn)
        } finally {
          rmSync(dir, { recursive: true, force: true })
        }
      },
    )

    it('inlines the incoming index and pages through shared rule excerpts', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'context-'))
      try {
        const contextFile = join(dir, 'review-context.md')
        const text = 'c'.repeat(254_000)
        writeFileSync(contextFile, text)
        mkdirSync(join(dir, 'incoming'))
        const index = join(dir, 'incoming', 'INDEX.md')
        const incoming = 'i'.repeat(64_991)
        writeFileSync(index, incoming)
        const exec = fakeExec('{"answer":4}', command(`cat ${index}`, 0, incoming))
        const prompt = `Read \`${index}\``
        const input = request({ prompt, transcript: true, addDirs: [dir], contextFile })
        const result = await harness.run(input, exec)
        const options = exec.mock.calls[0]?.[2]
        expect(options).toMatchObject({ stdin: expect.not.stringContaining(text) })
        const split = `in parts under 40,000 bytes per command: ${JSON.stringify([contextFile])}`
        expect(options).toMatchObject({ stdin: expect.stringContaining(split) })
        expect(options).toMatchObject({ stdin: expect.stringContaining(incoming) })
        expect(result.truncatedReviewInput).toBeUndefined()
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    })

    it('accepts a full 40,000-byte command even with many lines', () => {
      const log = command('cat rule-skills/a/SKILL.md', 0, 'x\n'.repeat(20_000))
      expect(
        codexTools(log, { cwd: '/checkout', addDirs: [] }).truncatedReviewInput,
      ).toBeUndefined()
    })

    it('flags oversized review input without crediting reads when a command fails', () => {
      const log = [
        command('cat diff/a.patch; rg -n foo diff/', 1, 'x'.repeat(40_001)),
        command('cat src/harness/fixtures/codex-ok.jsonl', 1, fixture('codex-ok.jsonl')),
      ].join('\n')
      const tools = codexTools(log, { cwd: process.cwd(), addDirs: [] })
      expect(tools.truncatedReviewInput).toBe(true)
      expect(tools.reads).toEqual([])
    })

    it('flags large unmarked output even when the event retains the entire read', () => {
      const log = fixture('codex-large-read.jsonl')
      const where = { cwd: process.cwd(), addDirs: [] }
      expect(codexTools(log, where).truncatedReviewInput).toBeUndefined()
      const restored = log.replace('<407796 bytes omitted>', 'x'.repeat(407796))
      expect(codexTools(restored, where).truncatedReviewInput).toBe(true)
    })

    it.each([
      ['find /run/rule-skills -name SKILL.md -exec cat {} +', true],
      ['ls /run/diff && cat /run/diff/*.patch', true],
      ['find rule-skills -name SKILL.md | xargs cat', true],
      ['find rule-skills -print0 | xargs -0 -n 5 cat', true],
      ['ls rule-skills; for f in rule-skills/*/*/SKILL.md; do cat "$f"; done', true],
      ['ls diff\ncat diff/*.patch', true],
      ['ls diff && if test -d diff; then cat diff/*.patch; fi', true],
      ['cat /run/rules/repo/AGENTS.md', true],
      ['cat /run/review-context.md', true],
      ['cat /checkout/src/review/rules/index-render.mts', undefined],
      ['cat merges/0001.patch', true],
      ['cat range-diff.txt', true],
      ['cat stack/12/0001.patch stack/12/0002.patch', true],
      ['head -100 incoming/0001.patch', true],
      ['rg "output truncated" /run/rule-skills/', undefined],
    ])('checks content reads for truncation in %s', (cmd, expected) => {
      const log = command(cmd, 0, fixture('codex-elision.txt'))
      const tools = codexTools(log, { cwd: '/checkout', addDirs: ['/run'] })
      expect(tools.truncatedReviewInput).toBe(expected)
    })

    it('does not mistake prose about truncation for a Codex elision', () => {
      const log = command('cat SKILL.md', 0, '5392 tokens truncated')
      const tools = codexTools(log, { cwd: '/checkout', addDirs: [] })
      expect(tools.commandOutputCutMarker).toEqual([false])
      expect(tools.truncatedReviewInput).toBeUndefined()
    })

    it('records an explicit truncation marker even for a skill glob', async () => {
      const cut = command('cat /run/rule-skills/*/*/SKILL.md', 0, fixture('codex-elision.txt'))
      const result = await runStep(
        request({ transcript: true }),
        [{ harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true }],
        fakeExec('{"answer":4}', [cut, stdout].join('\n')),
      )
      expect(result.ran.readsConfined).toBe(true)
      expect(result.ran.truncatedReviewInput).toBe(true)
    })

    it.each(['/bin/bash', 'bash', '/bin/zsh'])('counts reads in non-login %s shells', (shell) => {
      const log = command(`${shell} -c 'cat codex-ok.jsonl'`, 0, fixture('codex-ok.jsonl'))
      const cwd = join(import.meta.dirname, 'fixtures')
      expect(codexTools(log, { cwd, addDirs: [] }).reads).toStrictEqual(['codex-ok.jsonl'])
    })

    it('lists distinct reads and searches only for a transcript step', async () => {
      const on = await harness.run(request({ transcript: true }), fakeExec('{"answer":4}', stdout))
      expect(on.reads).toStrictEqual([])
      expect(on.searches).toStrictEqual(['rg -n foo src'])
      // Every command, in order, repeats included: a bench reads what the step opened from it.
      expect(on.commands).toStrictEqual([
        'exit 0: sed -n 1,9p src/a.ts',
        'exit 0: rg -n foo src',
        'exit 0: sed -n 1,9p src/a.ts',
        'exit 128: git show main:src/a.ts',
      ])
      const off = await harness.run(request(), fakeExec('{"answer":4}', stdout))
      expect([off.reads, off.searches, off.commands]).toStrictEqual([[], [], undefined])
    })

    it('shows the failed command and its output for a rejected answer', async () => {
      const failure = await harness
        .run(request(), fakeExec('not json', stdout))
        .catch((error: unknown) => error)
      expect(harness.describeFailure?.(failure).message).toBe(
        'Step did not reply with JSON.\nFailed commands:\nexit 128: git show main:src/a.ts -> fatal: not a git repository',
      )
    })

    it('shows the failed command beside a provider error', async () => {
      const errored = [stdout, fixture('codex-error.jsonl')].join('\n')
      const failure = await harness.run(request(), fakeExec('', errored)).catch((e: unknown) => e)
      expect(harness.describeFailure?.(failure).message).toBe(
        'Step failed: You have hit your usage limit.\nFailed commands:\nexit 128: git show main:src/a.ts -> fatal: not a git repository',
      )
    })

    it('classifies on the provider text, not on a failed command that names 429', async () => {
      const named = [
        command('/bin/bash -lc "git show HEAD:src/429.ts"', 128, 'fatal: 401 unauthorized path'),
        fixture('codex-ok.jsonl'),
      ].join('\n')
      const failure = await harness.run(request(), fakeExec('not json', named)).catch((e) => e)
      expect(harness.classifyFailure(failure)).toStrictEqual({ kind: 'other' })
      expect(harness.describeFailure?.(failure).message).toContain('src/429.ts')
    })

    it('ignores malformed command items and keeps odd ones', async () => {
      const raw = (item: object) => JSON.stringify({ type: 'item.completed', item })
      const odd = [
        raw({ type: 'command_execution', command: 7 }),
        raw({ type: 'agent_message', command: 'ls' }),
        raw({
          type: 'command_execution',
          command: 'cat a.ts',
          exit_code: 'x',
          aggregated_output: 1,
        }),
        raw({ type: 'command_execution', command: "bash -lc 'ls src'" }),
        raw({ type: 'command_execution', command: 'sh -c cat b.ts', exit_code: 0 }),
        raw({ type: 'command_execution', command: 'false', exit_code: 1, aggregated_output: '' }),
        raw({
          type: 'command_execution',
          command: 'cat big',
          exit_code: 2,
          aggregated_output: `${'x'.repeat(400)}\nend`,
        }),
        JSON.stringify({ type: 'item.completed' }),
        fixture('codex-ok.jsonl'),
      ].join('\n')
      const result = await harness.run(request({ transcript: true }), fakeExec('{"answer":4}', odd))
      expect(result.reads).toStrictEqual([])
      expect(result.searches).toStrictEqual(['ls src'])
      const failure = await harness.run(request(), fakeExec('no', odd)).catch((e: unknown) => e)
      expect(harness.describeFailure?.(failure).message).toBe(
        `Step did not reply with JSON.\nFailed commands:\nexit 1: false\nexit 2: cat big -> ${'x'.repeat(300)}...`,
      )
    })

    it('keeps the failed command when the process exits non-zero', async () => {
      const exec = vi.fn(async () => {
        throw new ExecError('codex exited 1', 1, stdout, new Error('x'))
      })
      const failure = await harness.run(request(), exec).catch((error: unknown) => error)
      expect(harness.describeFailure?.(failure).message).toContain('exit 128: git show')
    })
  })
})

describe('codex harness stall timeout', () => {
  it('passes it on, since `codex exec --json` prints each event as it happens', async () => {
    const exec = fakeExec('{"answer":4}')
    await harness.run(request({ stallTimeoutMs: 90_000 }), exec)
    expect(exec.mock.calls[0]?.[2]).toMatchObject({ stallTimeoutMs: 90_000 })
  })
})

it.each(['low', 'medium', 'high', 'xhigh'] as const)(
  'selects the Codex silence window for %s effort',
  async (effort) => {
    const exec = fakeExec('{"answer":4}')
    await harness.run(
      request({
        effort,
        stallTimeoutMs: 300_000,
        codexFullStallTimeoutMs: 600_000,
        timeoutMs: 900_000,
      }),
      exec,
    )
    expect(exec.mock.calls[0]?.[2]).toMatchObject({
      stallTimeoutMs: effort === 'low' ? 300_000 : 600_000,
      timeoutMs: 900_000,
    })
  },
)
