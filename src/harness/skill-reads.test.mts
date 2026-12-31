import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { codexTools } from './codex-output.mts'
import { skillAt, skillsPrinted } from './skill-reads.mts'

const long = `---\nname: long\n---\n${'A rule of the long skill.\n'.repeat(40)}`
const short = '---\nname: short\n---\nOne rule.\n'

let root = ''
let stagedSkills = new Map<string, string>()

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'skill-reads-'))
  writeFileSync(join(root, 'long.md'), long)
  writeFileSync(join(root, 'short.md'), short)
  writeFileSync(join(root, 'empty.md'), '')
  stagedSkills = new Map(
    ['long', 'short', 'empty', 'missing'].map((name) => [join(root, `${name}.md`), `team:${name}`]),
  )
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('staged skill loads', () => {
  it('finds a skill by its path, resolved from the step directory', () => {
    expect(skillAt('long.md', { stagedSkills, cwd: root })).toBe('team:long')
    expect(skillAt(join(root, 'other.md'), { stagedSkills, cwd: root })).toBeUndefined()
    expect(skillAt('long.md', {})).toBeUndefined()
  })

  it('finds a skill by a path through a symlink to its directory', () => {
    const link = join(root, 'link')
    symlinkSync('.', link)
    expect(skillAt(join(link, 'long.md'), { stagedSkills, cwd: root })).toBe('team:long')
    expect(skillAt(join(link, 'other.md'), { stagedSkills, cwd: root })).toBeUndefined()
  })

  it.each([
    ['the whole file', [long], ['team:long']],
    ['its start, as a cut leaves it', [long.slice(0, 300)], ['team:long']],
    ['numbered lines', [long.replaceAll(/^/gmu, '     1\t')], ['team:long']],
    ['two files in one output', [long + short], ['team:long', 'team:short']],
    ['a short file without its final newline', [short.trimEnd()], ['team:short']],
    ['less than the start', [long.slice(0, 100)], []],
    ['its name alone', [join('rule-skills', 'long.md')], []],
  ])('credits what printed %s', (_, outputs, expected) => {
    expect(skillsPrinted(outputs, stagedSkills)).toStrictEqual(expected)
  })

  it('credits nothing without staged skills', () => {
    expect(skillsPrinted([long], undefined)).toStrictEqual([])
  })

  it('gives a Codex run the skills its commands printed', () => {
    const log = JSON.stringify({
      type: 'item.completed',
      item: { type: 'command_execution', command: 'cat x', aggregated_output: long, exit_code: 0 },
    })
    const where = { cwd: root, addDirs: [] }
    expect(codexTools(log, where, stagedSkills).skills).toStrictEqual(['team:long'])
    expect(codexTools(log, where).skills).toStrictEqual([])
  })
})
