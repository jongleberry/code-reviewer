import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { cutInput } from './codex-cut.mts'

const patch = (name: string, size: number) =>
  `diff --git a/${name} b/${name}\n${`+${name}\n`.repeat(Math.ceil(size / (name.length + 2)))}`
const first = patch('a.ts', 150_000)
const middle = patch('b.ts', 150_000)
const last = patch('c.ts', 150_000)
const all = first + middle + last

const command = (text: string, output: string) => ({
  type: 'item.completed',
  item: { type: 'command_execution', command: text, aggregated_output: output, exit_code: 0 },
})
const call = (...commands: ReturnType<typeof command>[]) => [
  { type: 'item.started', item: { type: 'tool_call', tool: 'exec' } },
  ...commands,
  { type: 'item.completed', item: { type: 'tool_call', tool: 'exec' } },
]

describe('cutInput', () => {
  let run: string

  beforeEach(() => {
    run = mkdtempSync(join(tmpdir(), 'codex-cut-'))
    for (const dir of ['diff', 'transcripts']) mkdirSync(join(run, dir))
    writeFileSync(join(run, 'diff', '1.patch'), first)
    writeFileSync(join(run, 'diff', '2.patch'), middle)
    writeFileSync(join(run, 'diff', '3.patch'), last)
    writeFileSync(join(run, 'diff.patch'), all.trimEnd())
    writeFileSync(join(run, 'empty.md'), '')
    writeFileSync(join(run, 'transcripts', 'copy.jsonl'), middle)
  })
  afterEach(() => rmSync(run, { recursive: true, force: true }))

  const cut = (events: Record<string, unknown>[]) =>
    cutInput(events, { cwd: '/repo', addDirs: [run] })
  const everyPatch = () => command(`cat ${run}/diff/*.patch`, all)

  it('names the command, its size and the files in the middle of its output', () => {
    expect(cut([everyPatch()])).toStrictEqual([
      `\`cat diff/*.patch\` was cut: it printed ${all.length} bytes where one result holds 400000; lost: diff/2.patch`,
    ])
  })

  it('names the files in the middle of the commands of one call together', () => {
    const [line] = cut(
      call(
        command(`cat ${run}/diff/1.patch`, first),
        command(`cat ${run}/diff/2.patch`, middle),
        command(`cat ${run}/diff/3.patch`, last),
      ),
    )
    expect(line).toContain('one call of 3 commands (`cat diff/1.patch`, `cat diff/2.patch`,')
    expect(line).toContain('may have been cut: they printed')
    expect(line).toMatch(/may be lost: diff\/2\.patch$/u)
  })

  it('leaves the run directory out of a quoted path', () => {
    expect(cut([command(`cat "${run}"/diff/*.patch`, all)])[0]).toContain('`cat diff/*.patch`')
  })

  it('finds files printed with line numbers', () => {
    const numbered = all.replaceAll(/^/gmu, '     1\t')
    expect(cut([command(`cat -n ${run}/diff/*.patch`, numbered)])[0]).toContain('diff/2.patch')
  })

  it('keeps a lost patch that holds the text of a short staged file', () => {
    writeFileSync(join(run, 'count.txt'), '+b.ts\n')
    const short = command(`cat ${run}/count.txt`, '+b.ts\n')
    const [line, ...rest] = cut([everyPatch(), short])
    expect(line).toMatch(/lost: diff\/2\.patch$/u)
    expect(rest).toStrictEqual([])
  })

  it('keeps the hold when part of the middle is no staged file, even after its files are read', () => {
    writeFileSync(join(run, 'count.txt'), '24\n')
    const output = `${'x\n'.repeat(120_000)}24\n${'y\n'.repeat(120_000)}`
    const events = [command(`cat ${run}/*`, output), command(`cat ${run}/count.txt`, '24\n')]
    expect(cut(events)[0]).toMatch(/lost: count\.txt$/u)
  })

  it('names a file just past the cut when line numbers were unevenly spread', () => {
    const short = Array.from({ length: 10_000 }, (_, n) => `a${String(n).padStart(13, '0')}\n`)
    const long = `${'b'.repeat(225_000)}\n`
    writeFileSync(join(run, 'short.txt'), short.join(''))
    writeFileSync(join(run, 'long.txt'), long)
    // As printed, the numbered file ends 20,000 bytes into the lost part.
    const output = `${short.map((line) => `     1\t${line}`).join('')}${long}${'c'.repeat(225_000)}`
    expect(cut([command(`cat ${run}/*.txt`, output)])[0]).toContain('short.txt')
  })

  it('leaves out a result whose lost files were printed again, in pieces too', () => {
    const half = middle.indexOf('\n', middle.length / 2) + 1
    expect(
      cut([
        everyPatch(),
        command(`sed -n 1,9000p ${run}/diff/2.patch`, middle.slice(0, half)),
        command(`sed -n '9001,$p' ${run}/diff/2.patch`, middle.slice(half)),
      ]),
    ).toStrictEqual([])
  })

  it('does not count a search, a partial read or another cut result as reading a file again', () => {
    expect(cut([everyPatch(), command(`rg . ${run}/diff/2.patch`, middle)])).toHaveLength(1)
    expect(
      cut([everyPatch(), command(`head -n 9 ${run}/diff/2.patch`, middle.slice(0, 90))]),
    ).toHaveLength(1)
    expect(cut([everyPatch(), everyPatch()])).toHaveLength(2)
  })

  it('still reports a result whose files it cannot tell', () => {
    const matches = all.replaceAll(/^/gmu, 'diff.patch:')
    expect(cut([command(`cat ${run}/diff.patch | sed s/^/diff.patch:/`, matches)])[0]).toContain(
      'the lost files cannot be told from the output',
    )
  })

  it('bounds the files it names', () => {
    const files = Array.from({ length: 45 }, (_, index) => patch(`f${index}.ts`, 100))
    for (const [index, text] of files.entries()) writeFileSync(join(run, `${index}.txt`), text)
    const output = `${'x'.repeat(200_000)}\n${files.join('')}${'y'.repeat(200_000)}`
    expect(cut([command(`cat ${run}/*.txt`, output)])[0]).toMatch(/ and 5 more$/u)
  })

  it('reports nothing for a result that fits, or holds no review input', () => {
    expect(cut([command(`cat ${run}/diff/1.patch`, first)])).toStrictEqual([])
    expect(cut([command('cat src/big.ts', all)])).toStrictEqual([])
    expect(cutInput([everyPatch()], { cwd: '/repo', addDirs: [] })).toStrictEqual([])
  })
})
