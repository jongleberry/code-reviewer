import { describe, expect, it } from 'vitest'

import { OUTPUT_BYTES } from './codex-commands.mts'
import { cutInput } from './codex-cut.mts'

const command = (text: string, bytes: number) => ({
  type: 'item.completed',
  item: {
    type: 'command_execution',
    command: text,
    aggregated_output: 'x'.repeat(bytes),
    exit_code: 0,
  },
})
const exec = (type: string) => ({ type, item: { type: 'tool_call', tool: 'exec' } })
const call = (...commands: ReturnType<typeof command>[]) => [
  exec('item.started'),
  ...commands,
  exec('item.completed'),
]
const where = { cwd: '/repo', addDirs: ['/run'] }
const cut = (...events: Record<string, unknown>[]) => cutInput(events, where)
const half = OUTPUT_BYTES / 2

describe('cutInput', () => {
  it('reports a result one byte over the limit and not one that just fills it', () => {
    expect(cut(command('cat /run/diff/1.patch', OUTPUT_BYTES))).toStrictEqual([])
    expect(cut(command('cat /run/diff/1.patch', OUTPUT_BYTES + 1))).toStrictEqual([
      `\`cat diff/1.patch\` was cut: it printed ${OUTPUT_BYTES + 1} bytes where one result holds ${OUTPUT_BYTES}`,
    ])
  })

  it('adds up the commands of one call and names each', () => {
    const reads = (extra: number) =>
      cut(...call(command('cat diff/a.patch', half), command('cat diff/b.patch', half + extra)))
    expect(reads(0)).toStrictEqual([])
    expect(reads(1)).toStrictEqual([
      `one call of 2 commands (\`cat diff/a.patch\`, \`cat diff/b.patch\`) may have been cut: they printed ${OUTPUT_BYTES + 1} bytes where one result holds ${OUTPUT_BYTES}`,
    ])
  })

  it('does not add up the output of separate calls', () => {
    const read = command('cat diff/a.patch', half)
    const stray = exec('item.completed')
    expect(cut(...call(read), ...call(read), read, stray, ...call(read))).toStrictEqual([])
  })

  it.each([
    ['a staged file by path', 'cat /run/context.md', 1],
    ['a quoted staged path', "cat '/run/issue 1.md'", 1],
    ['a relative review input', 'cat review-context.md', 1],
    ['a search that prints files', 'find /run/diff -exec cat {} +', 1],
    ['a checkout file', 'cat src/big.ts', 0],
    ['a search of staged files', 'rg x /run/diff/', 0],
  ])('tells review input from other output: %s', (_, text, reported) => {
    expect(cut(command(text, OUTPUT_BYTES + 1))).toHaveLength(reported)
  })

  it('reports each cut result, though a later command reads the same file again', () => {
    const big = command('cat /run/diff/1.patch', OUTPUT_BYTES + 1)
    expect(cut(big, command('cat /run/diff/1.patch', 100), big)).toHaveLength(2)
  })

  it('leaves the run directory out of a quoted path', () => {
    expect(cut(command('cat "/run"/diff/*.patch', OUTPUT_BYTES + 1))[0]).toContain(
      '`cat diff/*.patch`',
    )
  })

  it('reports nothing for a step with no run directory', () => {
    const big = command('cat diff/a.patch', OUTPUT_BYTES + 1)
    expect(cutInput([big], { cwd: '/repo', addDirs: [] })).toStrictEqual([])
  })
})
