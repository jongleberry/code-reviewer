import { describe, expect, it } from 'vitest'

import { readStream } from './claude-stream.mts'
import { IncompleteRun } from './claude-usage.mts'

const use = (name: string, input: unknown, id: string, extra: object = {}) => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', name, input, id }] },
  ...extra,
})
const done = (id: string, isError?: boolean) => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: isError }] },
})
const stream = (...events: object[]) => events.map((event) => JSON.stringify(event)).join('\n')

const staged = {
  stagedSkills: new Map(
    ['a', 'b', 'sub', 'failed', 'silent', 'x'].map((name) => [`/r/${name}.ts`, `team:${name}`]),
  ),
}

describe('readStream reads and searches', () => {
  it('collects distinct files read and searches made, in first-use order', () => {
    const run = readStream(
      stream(
        use('Read', { file_path: '/r/b.ts' }, 'r1'),
        use('Grep', { pattern: 'retry', path: 'src', glob: '*.ts' }, 'g1'),
        use('Glob', { pattern: '**/*.md' }, 'g2'),
        done('r1'),
        done('g1'),
        done('g2'),
        use('Read', { file_path: '/r/a.ts' }, 'r2'),
        use('Read', { file_path: '/r/b.ts' }, 'r3'),
        use('Grep', { pattern: 'retry', path: 'src', glob: '*.ts' }, 'g3'),
        done('r2'),
        done('r3'),
        done('g3'),
        { type: 'result', structured_output: { findings: [] } },
      ),
      'Run',
      staged,
    )
    expect(run.skills).toEqual(['team:b', 'team:a'])
    expect(run.searches).toEqual(['retry in src glob *.ts', '**/*.md'])
  })

  it('skips calls that failed, never answered, or name nothing, and other tools', () => {
    const run = readStream(
      stream(
        use('Read', { file_path: '/r/failed.ts' }, 'r1'),
        use('Read', { file_path: '/r/silent.ts' }, 'r2'),
        use('Read', {}, 'r3'),
        use('Grep', { path: 'src' }, 'g1'),
        use('Grep', { pattern: 'failed' }, 'g2'),
        use('Bash', { pattern: 'x', file_path: '/r/x.ts' }, 'b1'),
        use('Read', null, 'r4'),
        done('r1', true),
        done('r3'),
        done('g1'),
        done('g2', true),
        done('b1'),
        done('r4'),
        { type: 'result', structured_output: { findings: [] } },
      ),
      'Run',
      staged,
    )
    expect(run.skills).toEqual([])
    expect(run.searches).toEqual([])
  })

  it('counts a subagent call like any other', () => {
    const run = readStream(
      stream(
        use('Read', { file_path: '/r/sub.ts' }, 'r1', { parent_tool_use_id: 'agent-1' }),
        done('r1'),
        { type: 'result', structured_output: { findings: [] } },
      ),
      'Run',
      staged,
    )
    expect(run.skills).toEqual(['team:sub'])
  })
})

it('ignores malformed content and a skill call without an id', () => {
  const log = stream(
    {
      type: 'assistant',
      message: { content: [null, { type: 'tool_use', name: 'Skill', input: { skill: 'a' } }] },
    },
    { type: 'user', message: { content: [{ type: 'tool_result' }] } },
  )
  expect(readStream(log, 'step').skills).toEqual([])
})

describe('readStream shell commands', () => {
  const answer = { type: 'result', structured_output: { findings: [] } }
  const doneWith = (id: string, content: unknown) => ({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content }] },
  })

  it('keeps each Bash call with its outcome, in call order', () => {
    const run = readStream(
      stream(
        use('Bash', { command: 'git log -S retry' }, 'b1'),
        use('Bash', { command: 'git log --all' }, 'b2'),
        use('Bash', { command: 'git show abc' }, 'b3'),
        use('Bash', { command: 'git grep retry' }, 'b4'),
        use('Bash', { command: 'git blame a.ts' }, 'b5'),
        use('Bash', { command: 'git diff' }, 'b6', { parent_tool_use_id: 'agent' }),
        use('Read', { file_path: '/r/a.ts' }, 'r1'),
        use('Bash', { command: 'git status' }, 'b7'),
        use('Bash', {}, 'b8'),
        done('b1'),
        doneWith('b2', "Claude requested permissions to use Bash, but you haven't granted it yet."),
        doneWith('b3', [{ type: 'text', text: 'Exit code 128\nfatal: bad object' }]),
        doneWith('b5', [{ type: 'image' }, 'x']),
        done('b6'),
        doneWith('b7', undefined),
        answer,
      ),
      'Run',
    )
    expect(run.commands).toEqual([
      'allowed: git log -S retry',
      'denied: git log --all',
      'failed: git show abc',
      'no result: git grep retry',
      'failed: git blame a.ts',
      'allowed: git diff',
      'failed: git status',
    ])
  })

  it('records an empty list when the run used no shell', () => {
    expect(readStream(stream(answer), 'Run').commands).toEqual([])
  })
})

describe('readStream StructuredOutput calls', () => {
  const calls = (...inputs: unknown[]) => ({
    type: 'assistant',
    message: {
      content: inputs.map((input, index) => ({
        type: 'tool_use',
        name: 'StructuredOutput',
        input,
        id: `so${index}`,
      })),
    },
  })
  const callOf = (input: unknown) => ({ type: 'tool_use', name: 'StructuredOutput', input })
  const finding = { findings: [{ title: 'Partition DROP blocked' }] }
  const answer = (structured_output: unknown) => ({ type: 'result', structured_output })

  it('fails the run when a later call replaces the findings with a different answer', () => {
    const output = stream(calls(finding, { findings: [] }), answer({ findings: [] }))
    expect(() => readStream(output, 'Rules')).toThrow(IncompleteRun)
  })

  it('keeps the answer when the calls are identical', () => {
    const output = stream(calls(finding, { ...finding }), answer(finding))
    expect(readStream(output, 'Rules').structured).toEqual(finding)
  })

  it('accepts a call the schema rejected followed by a corrected call', () => {
    const corrected = { findings: [{ title: 'Corrected' }] }
    const output = stream(
      calls({ findings: 'wrong' }),
      done('so0', true),
      { ...calls(corrected), message: { content: [{ ...callOf(corrected), id: 'so1' }] } },
      done('so1'),
      answer(corrected),
    )
    expect(readStream(output, 'Rules').structured).toEqual(corrected)
  })

  it('takes the later answer when the earlier one came while a background agent was pending', () => {
    const output = stream(
      use('Agent', { run_in_background: true }, 'a1'),
      {
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'a1' }] },
        tool_use_result: { status: 'async_launched', agentId: 't1' },
      },
      calls({ findings: [] }),
      { type: 'system', subtype: 'task_notification', tool_use_id: 'a1', task_id: 't1' },
      { ...calls(finding), message: { content: [{ ...callOf(finding), id: 'so9' }] } },
      answer(finding),
    )
    expect(readStream(output, 'Rules').structured).toEqual(finding)
  })

  it('ignores a subagent StructuredOutput call', () => {
    const output = stream(
      calls(finding),
      {
        type: 'assistant',
        message: { content: [{ ...callOf({ findings: [] }), id: 'sub0' }] },
        parent_tool_use_id: 'agent1',
      },
      answer(finding),
    )
    expect(readStream(output, 'Rules').structured).toEqual(finding)
  })
})
