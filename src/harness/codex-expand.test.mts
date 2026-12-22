import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { codexTools } from './codex-output.mts'

let root: string
let cwd: string
const text = (name: string) => `${name} first line\n${name} last line\n`
const FILES = ['a.patch', 'b.patch', '.hidden.patch', 'x/one.md', 'y/one.md', '01.txt', '02.txt']

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'expand-'))
  cwd = join(root, 'checkout')
  for (const dir of ['x', 'y', 'linked', 'many']) mkdirSync(join(cwd, dir), { recursive: true })
  for (const name of FILES) writeFileSync(join(cwd, name), text(name))
  writeFileSync(join(root, 'outside.patch'), text('outside'))
  symlinkSync(join(root, 'outside.patch'), join(cwd, 'linked', 'out.patch'))
  for (let i = 0; i <= 5000; i++) writeFileSync(join(cwd, 'many', `${i}.log`), '')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** The files a run is credited with, after one command printed the text of `printed`. */
function credited(command: string, printed: readonly string[], shell = '/bin/bash') {
  const log = JSON.stringify({
    type: 'item.completed',
    item: {
      type: 'command_execution',
      command: `${shell} -c "${command}"`,
      aggregated_output: printed.map((name) => text(name)).join(''),
      exit_code: 0,
    },
  })
  return codexTools(log, { cwd, addDirs: [] }).reads
}

describe('codex reads through bash patterns', () => {
  it.each([
    ['cat *.patch', ['a.patch', 'b.patch']],
    ['cat ./*.patch', ['a.patch', 'b.patch']],
    ['cat .*.patch', ['.hidden.patch']],
    ['cat {b,a}.patch', ['b.patch', 'a.patch']],
    ['cat {x,y}/one.md', ['x/one.md', 'y/one.md']],
    ['cat {{b,a}.patch,x/one.md}', ['b.patch', 'a.patch', 'x/one.md']],
    ['cat 0{1..2}.txt', ['01.txt', '02.txt']],
    ['cat {a,b}*.patch', ['a.patch', 'b.patch']],
    ["cat '.'/*.patch", ['a.patch', 'b.patch']],
    ["cat 'x/'one.md", ['x/one.md']],
  ])('credits %s with the files it printed', (command, files) => {
    expect(credited(command, files)).toStrictEqual(files)
  })

  it.each([
    ['output in another order', 'cat {b,a}.patch', ['a.patch', 'b.patch']],
    ['output that lacks a matched file', 'cat *.patch', ['b.patch']],
    ['output that holds a hidden file', 'cat *.patch', ['.hidden.patch', 'a.patch', 'b.patch']],
    ['a pattern that matches nothing', 'cat *.patch *.none', ['a.patch', 'b.patch']],
    ['a brace word that names no file', 'cat {a,gone}.patch', ['a.patch']],
    ['a quoted pattern', "cat '*.patch'", ['a.patch', 'b.patch']],
    ['a quoted brace', "cat '{a,b}.patch'", ['a.patch', 'b.patch']],
    ['a quoted part with a pattern character', "cat '{'a,b}.patch", ['a.patch', 'b.patch']],
    ['a pattern joined before a quoted one', "cat *'*'", ['a.patch']],
    ['a symlink among the matches', 'cat linked/*.patch', ['outside']],
    ['a path outside the checkout', 'cat ../*.patch', ['outside']],
    ['a pattern in a directory', 'cat */one.md', ['x/one.md', 'y/one.md']],
    ['a question mark', 'cat ?.patch', ['a.patch', 'b.patch']],
    ['a bracket', 'cat [ab].patch', ['a.patch', 'b.patch']],
    ['a double star', 'cat **.patch', ['a.patch', 'b.patch']],
    ['a missing directory', 'cat gone/*.patch', ['a.patch']],
    ['more words than the limit', 'cat {1..600}.txt', ['01.txt']],
    ['more matches than the limit', 'cat {a,b}.patch many/*.log', ['a.patch', 'b.patch']],
  ])('credits nothing for %s', (_, command, printed) => {
    expect(credited(command, printed)).toStrictEqual([])
  })

  it('credits nothing when the shell is not bash', () => {
    expect(credited('cat *.patch', ['a.patch', 'b.patch'], '/usr/bin/sh')).toStrictEqual([])
  })
})
