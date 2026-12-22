import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { ExecError } from '../review/benchmark/exec.mts'
import { ReviewError } from '../review/finding.mts'
import { AGY_TOOL_NOTE, agyToolNote } from './agy-args.mts'
import { harness } from './agy.mts'
import { READ_ONLY, type HarnessRun } from './types.mts'

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
const request = (overrides: Partial<HarnessRun> = {}): HarnessRun => ({
  prompt: 'P',
  label: 'Step',
  model: 'm1',
  maxTurns: 4,
  schema: { type: 'object' },
  can: READ_ONLY,
  readsOutsideCheckout: true,
  ...overrides,
})
const run = (stdout: string, overrides: Partial<HarnessRun> = {}) =>
  harness.run(
    request(overrides),
    vi.fn(async () => stdout),
  )
const okExec = () =>
  vi.fn(async (_c: string, _a: string[], _o?: object) => fixture('agy-synthetic-ok.json'))

const BASE = [
  '-p',
  `P\n\n${AGY_TOOL_NOTE}`,
  '--model',
  'm1',
  '--output-format',
  'json',
  '--json-schema',
  '{"type":"object"}',
  '--sandbox',
  '--settings',
  '{"permissions":{"allow":["read_url(invalid)"]}}',
  '--disable-slash-commands',
]
const withWeb = (web: string[]) => ({ can: { ...READ_ONLY, web } })

describe('agy harness run', () => {
  it('runs a read-only step with exactly these arguments', async () => {
    const exec = okExec()
    await harness.run(request(), exec)
    expect(exec.mock.calls[0]).toStrictEqual(['agy', BASE, { stdoutFile: expect.any(Function) }])
  })

  it('passes effort, add-dirs, cwd, timeout and env, and never a permissive flag', async () => {
    const exec = okExec()
    await harness.run(
      request({ effort: 'xhigh', addDirs: ['/a', '/b'], cwd: '/t', timeoutMs: 5, env: { K: 'v' } }),
      exec,
    )
    expect(exec.mock.calls[0]).toStrictEqual([
      'agy',
      [...BASE, '--effort', 'xhigh', '--add-dir', '/a', '--add-dir', '/b'],
      { stdoutFile: expect.any(Function), cwd: '/t', timeoutMs: 5, env: { K: 'v' } },
    ])
    const args = exec.mock.calls[0]?.[1] ?? []
    expect(args).not.toContain('--dangerously-skip-permissions')
    expect(args).not.toContain('auto')
    expect(args).not.toContain('max')
  })

  it.each(['low', 'medium', 'high', 'xhigh'])(
    'leaves --effort out when the model id already ends in -%s',
    async (suffix) => {
      const exec = okExec()
      await harness.run(request({ model: `gemini-4-hydrogen-${suffix}`, effort: 'low' }), exec)
      const args = exec.mock.calls[0]?.[1] ?? []
      expect(args).toContain(`gemini-4-hydrogen-${suffix}`)
      expect(args).not.toContain('--effort')
    },
  )

  it('still passes --effort for a model id with no effort suffix', async () => {
    const exec = okExec()
    await harness.run(request({ model: 'gemini-4-hydrogen', effort: 'low' }), exec)
    const args = exec.mock.calls[0]?.[1] ?? []
    expect(args.slice(args.indexOf('--effort'), args.indexOf('--effort') + 2)).toEqual([
      '--effort',
      'low',
    ])
  })

  it.each([
    ['reads outside the checkout', { readsOutsideCheckout: false }],
    ['shell prefixes', { can: { ...READ_ONLY, shell: ['git log'], readOnlyShell: false } }],
  ])('refuses %s before running anything', async (what, overrides) => {
    const exec = okExec()
    const attempt = harness.run(request(overrides), exec)
    await expect(attempt).rejects.toThrow(`agy cannot confine: ${what}`)
    expect(exec).not.toHaveBeenCalled()
  })

  it('allows only the granted hosts: one read_url rule each, and a note naming them', async () => {
    const exec = okExec()
    await harness.run(request(withWeb(['docs.a.test', 'b.test'])), exec)
    const args = exec.mock.calls[0]?.[1] ?? []
    const settings = args[args.indexOf('--settings') + 1] ?? ''
    expect(JSON.parse(settings)).toStrictEqual({
      permissions: { allow: ['read_url(docs.a.test)', 'read_url(b.test)'] },
    })
    expect(args[1]).toBe(`P\n\n${agyToolNote(['docs.a.test', 'b.test'])}`)
    expect(args[1]).toContain('curl -sL <https URL>')
    expect(args[1]).not.toContain('do not run shell commands')
    expect(args[1]).toContain('docs.a.test, b.test')
    expect(args.at(-1)).toBe('--disable-slash-commands')
  })

  it('allows the review reference hosts on a step that grants no web, with the plain note', async () => {
    const exec = okExec()
    await harness.run(request({ referenceDomains: ['docs.aws.amazon.com'] }), exec)
    expect(exec.mock.calls[0]?.[1]).toStrictEqual([
      ...BASE.slice(0, 1),
      `P\n\n${AGY_TOOL_NOTE}`,
      ...BASE.slice(2, 10),
      '{"permissions":{"allow":["read_url(docs.aws.amazon.com)"]}}',
      '--disable-slash-commands',
    ])
  })

  it('allows reference hosts and the step hosts together, once each, and notes the step hosts', async () => {
    const exec = okExec()
    await harness.run(
      request({ ...withWeb(['a.test']), referenceDomains: ['b.test', 'a.test'] }),
      exec,
    )
    const args = exec.mock.calls[0]?.[1] ?? []
    expect(JSON.parse(args[args.indexOf('--settings') + 1] ?? '')).toStrictEqual({
      permissions: { allow: ['read_url(b.test)', 'read_url(a.test)'] },
    })
    expect(args[1]).toBe(`P\n\n${agyToolNote(['a.test'])}`)
  })

  it.each(['*.a.test', 'https://a.test', 'a b.test'])(
    'refuses the reference host %j before running anything',
    async (host) => {
      const exec = okExec()
      await expect(harness.run(request({ referenceDomains: [host] }), exec)).rejects.toThrow(
        'agy cannot confine: web host',
      )
      expect(exec).not.toHaveBeenCalled()
    },
  )

  it('allows one host with a single rule and keeps the note plain without hosts', async () => {
    const exec = okExec()
    await harness.run(request(withWeb(['a.test'])), exec)
    const args = exec.mock.calls[0]?.[1] ?? []
    expect(args).toContain('{"permissions":{"allow":["read_url(a.test)"]}}')
    expect(agyToolNote([])).toBe(AGY_TOOL_NOTE)
    expect(AGY_TOOL_NOTE).not.toContain('curl')
  })

  it.each([
    '*.a.test',
    'https://a.test',
    'a.test:443',
    'a.test/x',
    'a b.test',
    'a.test)',
    '(a.test',
    '',
  ])('refuses the web host %j before running anything', async (host) => {
    const exec = okExec()
    await expect(harness.run(request(withWeb([host])), exec)).rejects.toThrow(
      'agy cannot confine: web host',
    )
    expect(exec).not.toHaveBeenCalled()
  })

  it('reads the answer from fenced reply text, and usage from the object', async () => {
    const result = await harness.run(request(), okExec())
    expect(result.structured).toStrictEqual({ answer: 4 })
    expect(result.reportedUsage).toStrictEqual(result.usage)
    expect(result.usage).toStrictEqual({
      costUsd: 0.5,
      turns: 3,
      durationMs: null,
      inputTokens: 10,
      outputTokens: 2,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      byModel: {
        m1: {
          costUsd: 0.5,
          inputTokens: 10,
          outputTokens: 2,
          cacheReadTokens: null,
          cacheCreationTokens: null,
        },
      },
    })
  })

  it('prefers a structured object, and reads a bare JSON reply', async () => {
    expect((await run('{"structuredOutput":{"a":1},"result":"{\\"b\\":2}"}')).structured).toEqual({
      a: 1,
    })
    expect((await run('{"result":"{\\"b\\":2}"}')).structured).toEqual({ b: 2 })
  })

  it.each(['{}', '{"result":"prose"}', '{"result":"[1]"}', '{"result":5}', '{"result":[1]}'])(
    'leaves the answer undefined for %j and reads usage as null',
    async (stdout) => {
      const result = await run(stdout)
      expect(result.structured).toBeUndefined()
      expect(result.usage.costUsd).toBeNull()
      expect(result.usage.inputTokens).toBeNull()
    },
  )

  it('reports a denied action when there is no answer, with the real agy output shape', async () => {
    const stdout = JSON.stringify({
      status: 'SUCCESS',
      response: '',
      denied_actions: [{ action: 'command', display_name: 'Bash' }, {}, 'x'],
    })
    await expect(run(stdout)).rejects.toThrow(
      'Step failed: agy denied Bash, an action, an action: headless mode cannot approve it.',
    )
    expect(
      (await run('{"structured_output":{"a":1},"denied_actions":[{"action":"c"}]}')).structured,
    ).toEqual({ a: 1 })
    expect((await run('{"denied_actions":[]}')).structured).toBeUndefined()
    expect((await run('{"denied_actions":"x"}')).structured).toBeUndefined()
  })

  it('keeps the usage of a denied run on the error and in describeFailure', async () => {
    const usage = {
      input_tokens: 20664,
      output_tokens: 227,
      thinking_tokens: 79,
      cache_read_tokens: 16348,
    }
    const stdout = JSON.stringify({
      usage,
      denied_actions: [{ action: 'write_file', display_name: 'Edit' }],
    })
    const error = await run(stdout).catch((caught: unknown) => caught)
    const described = harness.describeFailure(error)
    expect(described.message).toBe('Step failed: agy denied Edit: headless mode cannot approve it.')
    expect(described.usage).toMatchObject({
      inputTokens: 20664,
      outputTokens: 306,
      cacheReadTokens: 16348,
    })
  })

  it('reads agy usage keys, adding thinking tokens to output', async () => {
    const usage = { input_tokens: 5, output_tokens: 2, thinking_tokens: 3, cache_read_tokens: 7 }
    const result = await run(JSON.stringify({ structured_output: {}, usage }))
    expect(result.usage).toMatchObject({ inputTokens: 5, outputTokens: 5, cacheReadTokens: 7 })
    const thinkingOnly = await run(JSON.stringify({ usage: { thinking_tokens: 3 } }))
    expect(thinkingOnly.usage.outputTokens).toBe(3)
  })

  it.each(['', 'not json', '[1]', 'null'])('rejects malformed stdout %j', async (stdout) => {
    await expect(run(stdout)).rejects.toThrow(ReviewError)
  })

  it.each([
    ['{"error":"boom"}', 'boom'],
    ['{"error":{"message":"deep"}}', 'deep'],
    [fixture('agy-synthetic-error.json'), 'synthetic failure'],
  ])('rejects an error printed with a zero exit: %j', async (stdout, message) => {
    await expect(run(stdout)).rejects.toThrow(`Step failed: ${message}`)
  })

  it.each(['{"error":{}}', '{"type":"error"}'])('does not read %j as an error', async (stdout) => {
    expect((await run(stdout)).structured).toBeUndefined()
  })
})

describe('agy describeFailure and classifyFailure', () => {
  it('keeps the error a failed run printed', () => {
    const error = new ExecError('agy exited 1\nx', 1, fixture('agy-synthetic-error.json'), null)
    expect(harness.describeFailure(error)).toStrictEqual({
      message: 'agy exited 1: synthetic failure',
      usage: null,
    })
  })

  it.each(['', '[]'])('keeps the exec message for stdout %j', (stdout) => {
    const error = new ExecError('agy exited 1', 1, stdout, null)
    expect(harness.describeFailure(error).message).toBe('agy exited 1')
  })

  it('reports other errors by message', () => {
    expect(harness.describeFailure(new Error('x'))).toStrictEqual({ message: 'x', usage: null })
    expect(harness.describeFailure('y')).toStrictEqual({ message: 'y', usage: null })
  })

  it('classifies the sign-in message as auth and nothing else', () => {
    const out = new Error('agy exited 1\nYou are not logged into Antigravity.')
    expect(harness.classifyFailure(out)).toStrictEqual({ kind: 'auth' })
    expect(harness.classifyFailure(new Error('429'))).toStrictEqual({ kind: 'other' })
    expect(harness.classifyFailure('x')).toStrictEqual({ kind: 'other' })
  })
})

it('takes skill loads from completed tool events and ignores claimed skills', async () => {
  const tool = (tool_info: unknown, error = false) => ({
    event: 'step_update',
    step_update: { step_type: 'tool', state: 'DONE', tool_info, error },
  })
  const view = { name: 'view_file', parameters: { Path: '/run/a/SKILL.md' } }
  const events = [
    tool(null),
    tool(view, true),
    tool(view),
    tool({ name: 'view_file', parameters: { Path: '/run/src/a.ts' } }),
    tool({
      name: 'run_command',
      parameters: { CommandLine: 'cat b' },
      output: '---\nname: b\n---\n',
    }),
    tool({
      name: 'run_command',
      parameters: { CommandLine: 'echo c' },
      output: '/run/c/SKILL.md',
    }),
    { event: 'result', result: { structured_output: { skills: ['b'] } } },
  ]
  const dir = mkdtempSync(join(tmpdir(), 'agy-skills-'))
  writeFileSync(join(dir, 'b.md'), '---\nname: b\n---\n')
  const options = {
    transcript: true,
    stagedSkills: new Map([
      ['/run/a/SKILL.md', 'a'],
      [join(dir, 'b.md'), 'b'],
    ]),
    cwd: '/run',
  }
  const result = await run(events.map((event) => JSON.stringify(event)).join('\n'), options)
  rmSync(dir, { recursive: true, force: true })
  expect(result.skills).toEqual(['a', 'b'])
  await expect(run(JSON.stringify(tool(view)), options)).rejects.toThrow(
    'Step ended without a result: agy streamed 1 event but no result event',
  )
})

describe('agy stream-json shapes observed from agy 1.6.1', () => {
  const staged = {
    transcript: true,
    stagedSkills: new Map([['/run/x/SKILL.md', 'x']]),
    cwd: '/run',
  }
  const stream = (name: string) => run(fixture(name), staged)

  it('reads the answer from result.structured_output and sums usage at the top level only', async () => {
    const result = await stream('agy-stream-structured.jsonl')
    expect(result.structured).toStrictEqual({ answer: 'ok' })
    expect(result.usage).toMatchObject({
      costUsd: null,
      turns: 2,
      inputTokens: 27125,
      outputTokens: 121,
      cacheReadTokens: 22607,
      cacheCreationTokens: null,
    })
    expect(Object.keys(result.usage.byModel)).toStrictEqual(['m1'])
  })

  it('has no answer for a run that ended in prose after a tool call, and no load from echo', async () => {
    const result = await stream('agy-stream-tool-run.jsonl')
    expect(result.structured).toBeUndefined()
    expect(result.skills).toStrictEqual([])
    expect(result.usage.turns).toBe(1)
  })

  it.each([
    ['agy-stream-error.jsonl', 'invalid model selection'],
    ['agy-stream-print-timeout.jsonl', 'print timeout after 3s'],
  ])('fails %s with the error the result event carries', async (name, message) => {
    await expect(stream(name)).rejects.toThrow(`Step failed: ${message}`)
  })

  it.each([
    ['agy-stream-error.jsonl', 1, 'invalid model selection'],
    ['agy-stream-print-timeout.jsonl', 3, 'print timeout after 3s'],
  ])('keeps the result error of %s when agy exits %i', (name, code, message) => {
    const error = new ExecError(`agy exited ${code}\nx`, code, fixture(name), null)
    const { message: described, usage } = harness.describeFailure(error)
    expect(described).toMatch(new RegExp(`^agy exited ${code}: ${message}`))
    expect(usage).toBeNull()
  })

  it('reports an interrupted stream as a missing result, not as malformed JSON', async () => {
    const attempt = stream('agy-stream-interrupted.jsonl')
    await expect(attempt).rejects.toThrow(
      'Step ended without a result: agy streamed 3 events but no result event',
    )
    await expect(attempt).rejects.not.toThrow('did not print JSON')
  })

  it.each(['', 'agy: not JSON', '[1]'])('still reports %j as not printing JSON', async (stdout) => {
    await expect(run(stdout, staged)).rejects.toThrow('did not print JSON')
  })
})
