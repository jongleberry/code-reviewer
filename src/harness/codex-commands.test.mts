import { describe, expect, it } from 'vitest'

import { codexTools } from './codex-output.mts'

const command = (cmd: string, output: string) =>
  JSON.stringify({
    type: 'item.completed',
    item: { id: 'i', type: 'command_execution', command: cmd, aggregated_output: output },
  })
const exec = (type: string) =>
  JSON.stringify({ type, item: { id: 'e', type: 'tool_call', tool: 'exec' } })
const call = (...commands: string[]) =>
  [exec('item.started'), ...commands, exec('item.completed')].join('\n')
const half = 'x'.repeat(200_000)
const cut = (log: string) => codexTools(log, { cwd: '/checkout', addDirs: [] }).truncatedReviewInput

describe('codex exec results', () => {
  it.each([
    ['two reads past the limit together', ['cat diff/a.patch', 'cat diff/b.patch'], 1, true],
    ['two reads that fill it', ['cat diff/a.patch', 'cat diff/b.patch'], 0, undefined],
    ['checkout reads past it', ['cat src/a.ts', 'cat src/b.ts'], 1, undefined],
    ['searches of staged files past it', ['rg x diff/', 'rg y diff/'], 1, undefined],
  ])('checks one result: %s', (_, [first, second], extra, expected) => {
    const log = call(
      command(first as string, half),
      command(second as string, half + 'x'.repeat(extra)),
    )
    expect(cut(log)).toBe(expected)
  })

  it('does not add up the output of separate calls', () => {
    const read = command('cat diff/a.patch', half)
    const stray = exec('item.completed')
    expect(cut([call(read), call(read), read, stray, call(read)].join('\n'))).toBeUndefined()
  })
})
