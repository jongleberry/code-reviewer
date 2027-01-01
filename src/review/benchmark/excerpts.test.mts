import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { EXCERPTS_FILE, excerptWriter, parseExcerpts } from './excerpts.mts'

const PLUGIN = fileURLToPath(new URL('../context/fixtures/plugin', import.meta.url))

describe('parseExcerpts', () => {
  it('is unset without the flag, whatever else is given', () => {
    expect(parseExcerpts(undefined, false, true)).toBeUndefined()
  })

  it('accepts both arms with --select and rejects anything else', () => {
    expect(parseExcerpts('alongside', true, false)).toBe('alongside')
    expect(parseExcerpts('replace', true, false)).toBe('replace')
    expect(() => parseExcerpts('both', true, false)).toThrow('alongside or replace')
  })

  it('needs --select and rules', () => {
    expect(() => parseExcerpts('replace', false, false)).toThrow('needs --select')
    expect(() => parseExcerpts('replace', true, true)).toThrow('--no-rules')
  })
})

describe('excerptWriter', () => {
  const plugins = JSON.stringify([
    { id: 'ratchet-workflows@m', enabled: true, scope: 'user', installPath: PLUGIN },
  ])
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })
  const snap = () => {
    const dir = mkdtempSync(join(tmpdir(), 'excerpts-'))
    dirs.push(dir)
    return dir
  }
  const run = async (mode: 'alongside' | 'replace', selected: string[], dir = snap()) => {
    const written = new Map<string, string>()
    const write = await excerptWriter(mode, {
      exec: async () => plugins,
      readFile: (path) => path,
      writeFile: (path, text) => void written.set(path, text),
    })
    await write(dir, selected)
    return { written, dir }
  }

  it('writes the excerpts of the selected skills only, marked in the replace arm', async () => {
    const { written, dir } = await run('replace', ['ratchet-workflows:sample-prose'])
    const text = written.get(join(dir, EXCERPTS_FILE)) as string
    expect(text).toContain('### ratchet-workflows:sample-prose')
    expect(text).toContain('Status: not quoted')
    expect(text).not.toContain('sample-rules')
  })

  it('leaves the alongside arm unmarked and still writes a file when nothing is selected', async () => {
    const marked = await run('alongside', ['ratchet-workflows:sample-prose'])
    expect(marked.written.get(join(marked.dir, EXCERPTS_FILE))).not.toContain('Status:')
    const empty = await run('replace', [])
    expect(empty.written.get(join(empty.dir, EXCERPTS_FILE))).toContain('# Review context')
  })

  it('points each Full skill at a copy inside the snapshot, not the plugin cache', async () => {
    const { written, dir } = await run('alongside', ['ratchet-workflows:sample-prose'])
    const staged = join(dir, '.review', 'rule-skills', '_all', 'ratchet-workflows')
    const text = written.get(join(dir, EXCERPTS_FILE)) as string
    expect(text).toContain(`Full skill: ${join(staged, 'prose-skill', 'SKILL.md')}`)
    expect(text).not.toContain(PLUGIN)
    expect(existsSync(join(staged, 'prose-skill', 'SKILL.md'))).toBe(true)
  })

  it('resolves a link from a selected skill to one that is not selected', async () => {
    const { written, dir } = await run('alongside', ['ratchet-workflows:sample-prose'])
    const skills = join(dir, '.review', 'rule-skills')
    const file = join(skills, '_all', 'ratchet-workflows', 'prose-skill', 'SKILL.md')
    const link = /\]\((\S+)\)/u.exec(readFileSync(file, 'utf8'))?.[1] as string
    expect(link).toContain('rules-skill')
    expect(existsSync(join(dirname(file), link))).toBe(true)
    expect(existsSync(join(skills, 'ratchet-workflows', 'rules-skill'))).toBe(false)
    expect(written.get(join(dir, EXCERPTS_FILE))).not.toContain(
      '### ratchet-workflows:sample-rules',
    )
  })

  it('lists absolute Full skill paths when the snapshot directory is relative', async () => {
    const abs = snap()
    const { written } = await run(
      'alongside',
      ['ratchet-workflows:sample-prose'],
      relative(process.cwd(), abs),
    )
    const text = written.get(join(relative(process.cwd(), abs), EXCERPTS_FILE)) as string
    const path = /Full skill: (\S+)/u.exec(text)?.[1] as string
    expect(isAbsolute(path)).toBe(true)
    expect(existsSync(path)).toBe(true)
  })
})
