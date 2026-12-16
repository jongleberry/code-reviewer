import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { HarnessRefusal } from './refusal.mts'
import { inlineContext } from './codex-context.mts'
import { codexTools } from './codex-output.mts'

const lines = (name: string, count: number) =>
  Array.from({ length: count }, (_, at) => `${name} line ${at + 1}`)
const text = (name: string, count: number) => `${lines(name, count).join('\n')}\n`

let root = ''
let where = { cwd: '', addDirs: [''] }

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'codex-reads-'))
  const tree = join(root, 'tree')
  const run = join(root, 'run')
  mkdirSync(join(tree, 'src', 'sub'), { recursive: true })
  mkdirSync(run)
  writeFileSync(join(tree, 'src', 'a.ts'), text('a', 8))
  writeFileSync(join(tree, 'src', 'b.ts'), text('b', 3))
  writeFileSync(join(tree, 'src', 'sub', 'a.ts'), text('sub a', 4))
  writeFileSync(join(tree, 'a.ts'), text('root a', 4))
  writeFileSync(join(tree, 'src', 'big.ts'), text('big', 200))
  writeFileSync(join(tree, 'src', 'empty.ts'), '')
  writeFileSync(join(tree, 'src', 'ab.ts'), 'x\n')
  writeFileSync(join(tree, 'src', 'blank.ts'), 'one\n\nthree\n')
  writeFileSync(join(run, 'context.md'), text('context', 3))
  writeFileSync(join(root, 'outside.ts'), text('outside', 3))
  mkdirSync(join(root, 'elsewhere'))
  writeFileSync(join(root, 'elsewhere', 'a.ts'), text('elsewhere', 3))
  symlinkSync(join(root, 'outside.ts'), join(tree, 'src', 'link-out.ts'))
  symlinkSync(join(tree, 'src', 'a.ts'), join(tree, 'src', 'link-in.ts'))
  symlinkSync(join(root, 'elsewhere'), join(tree, 'linkdir'))
  writeFileSync(join(tree, 'src', 'huge.ts'), 'x'.repeat(2 * 1024 * 1024))
  execFileSync('mkfifo', [join(tree, 'src', 'pipe.ts')])
  where = { cwd: tree, addDirs: [run] }
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const event = (command: string, output: string, exitCode = 0) =>
  JSON.stringify({
    type: 'item.completed',
    item: {
      id: 'i',
      type: 'command_execution',
      command: `/bin/bash -lc "${command}"`,
      aggregated_output: output,
      exit_code: exitCode,
      status: exitCode === 0 ? 'completed' : 'failed',
    },
  })
const reads = (command: string, output: string, exitCode = 0) =>
  codexTools(event(command, output, exitCode), where).reads

describe('codex reads from command output', () => {
  it.each([1_048_576, 1_048_577])('verifies staged excerpts at %i bytes', (size) => {
    const path = join(root, 'run', `skill-${size}.md`)
    const content = 'rule\nsecond\n'.padEnd(size - 6, 'x') + '\nlast\n'
    writeFileSync(path, content)
    expect(reads(`sed -n 1p ${path}`, 'rule\n')).toStrictEqual([path])
    expect(reads(`sed -n 2p ${path}`, 'rule\n')).toStrictEqual([])
    expect(reads(`head -2 ${path}`, 'rule\nsecond\n')).toStrictEqual([path])
    expect(reads(`tail -n 1 ${path}`, 'last\n')).toStrictEqual([path])
    expect(reads(`cat ${path}`, content.slice(0, 300))).toStrictEqual(
      size === 1_048_576 ? [path] : [],
    )
  })

  it('does not credit a tail when the staged file shrinks during verification', () => {
    const path = join(root, 'run', 'shrinking.md')
    writeFileSync(path, 'x'.repeat(1_048_576) + '\nrule\n')
    const read = fs.readSync
    using short = vi.spyOn(fs, 'readSync').mockImplementationOnce((...args) => read(...args) - 1)
    expect(reads(`tail -1 ${path}`, 'rule\n')).toStrictEqual([])
    expect(short).toHaveBeenCalledOnce()
  })

  it('rejects an unfinished line even when the output matches a long prefix', () => {
    for (const command of ['head -1', 'sed -n 1p', 'tail -1']) {
      expect(reads(`${command} src/huge.ts`, 'x'.repeat(300))).toStrictEqual([])
    }
  })

  it('counts a file whose content the command printed', () => {
    expect(reads('cat src/a.ts', text('a', 8))).toStrictEqual(['src/a.ts'])
  })

  it('does not count a relative path from a subdirectory that names another file at the root', () => {
    // The command ran in src/sub, but the checkout root has its own a.ts with other content.
    expect(reads('cat a.ts', text('sub a', 4))).toStrictEqual([])
    expect(reads('cat a.ts', text('root a', 4))).toStrictEqual(['a.ts'])
  })

  it('counts every file of a multi-file cat only when the concatenation matches', () => {
    const both = text('a', 8) + text('b', 3)
    expect(reads('cat src/a.ts src/b.ts', both)).toStrictEqual(['src/a.ts', 'src/b.ts'])
    expect(reads('cat src/a.ts src/b.ts', text('a', 8))).toStrictEqual([])
  })

  it.each([
    ["sed -n '2,4p' src/a.ts", lines('a', 8).slice(1, 4), ['src/a.ts']],
    ["sed -n '3p' src/a.ts", lines('a', 8).slice(2, 3), ['src/a.ts']],
    ["sed -n '2,4p' src/a.ts", lines('a', 8).slice(0, 3), []],
    ["sed -n '4,2p' src/a.ts", [], []],
    ['head -3 src/a.ts', lines('a', 8).slice(0, 3), ['src/a.ts']],
    ['head -n 2 src/a.ts', lines('a', 8).slice(0, 2), ['src/a.ts']],
    ['tail -2 src/a.ts', lines('a', 8).slice(-2), ['src/a.ts']],
    ['tail -n 100 src/a.ts', lines('a', 8), ['src/a.ts']],
    ['tail -2 src/a.ts', lines('a', 8).slice(0, 2), []],
  ])('checks %s against the lines it selects', (command, printed, expected) => {
    expect(reads(command, `${printed.join('\n')}\n`)).toStrictEqual(expected)
  })

  it('strips the numbering of nl and counts a blank line', () => {
    const numbered = ['     1\tone', '     2\t', '     3\tthree'].join('\n')
    expect(reads('nl -ba src/blank.ts', `${numbered}\n`)).toStrictEqual(['src/blank.ts'])
    expect(reads('nl -ba src/blank.ts', 'one\nthree\n')).toStrictEqual([])
  })

  it('flags 149,019 bytes across 25 skills even with a short, unmarked event', () => {
    const run = join(root, 'review output')
    const location = { cwd: where.cwd, addDirs: [run] }
    for (let i = 0; i < 25; i++) {
      const dir = join(run, 'rule-skills', 'group', String(i))
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'SKILL.md'), 'x'.repeat(i < 19 ? 5961 : 5960))
    }
    const log = readFileSync(new URL('./fixtures/codex-skill-glob.jsonl', import.meta.url), 'utf8')
    const result = codexTools(log, { cwd: run, addDirs: [run] })
    const prefix = event(`cat '${run}/rule-skills'/*/*/SKILL.md`, 'short')
    expect(codexTools(prefix, location).truncatedReviewInput).toBe(true)
    const literal = event(`cat '${run}/rule-skills/*/*/SKILL.md'`, 'short')
    expect(codexTools(literal, location).truncatedReviewInput).toBeUndefined()
    expect(result.truncatedReviewInput).toBe(true)
    expect(result.reads).toEqual([])
    expect(result.commandOutputBytes).toEqual([58])
  })

  it('skips missing files, directories and links outside the run', () => {
    const run = join(root, 'run')
    symlinkSync(join(where.cwd, 'src'), join(run, 'linked'))
    const log = event(`cat -- ${run}/missing ${run}/linked/huge.ts ${run}/linked ${run}`, 'short')
    expect(codexTools(log, where).truncatedReviewInput).toBeUndefined()
  })

  it('sums listed run files at the byte threshold and ignores partial views', () => {
    const a = join(root, 'run', 'since.patch')
    const b = join(root, 'run', 'second file')
    writeFileSync(a, 'é'.repeat(10_000))
    writeFileSync(b, 'y'.repeat(20_000))
    const log = event(`cat ${a} '${b}'`, '…')
    expect(codexTools(log, where).truncatedReviewInput).toBeUndefined()
    writeFileSync(b, 'y'.repeat(20_001))
    const result = codexTools(log, where)
    expect(result.truncatedReviewInput).toBe(true)
    expect(result.commandOutputBytes).toEqual([3])
    expect(
      codexTools(event(`head -1 ${a} '${b}'`, '…'), where).truncatedReviewInput,
    ).toBeUndefined()
  })

  it('flags a cut-off combined read but not a complete page or a checkout read', () => {
    const patch = join(root, 'run', 'diff.patch')
    const big = text('diff', 200)
    writeFileSync(patch, big)
    const skill = join(root, 'run', 'SKILL.md')
    writeFileSync(skill, text('rule', 50))
    const cut = event(`cat ${skill} ${patch}`, text('rule', 50))
    expect(codexTools(cut, where).truncatedReviewInput).toBe(true)
    expect(codexTools(cut, where).reads).toEqual([skill])
    expect(reads(`cat ${patch} ${skill}`, big)).toEqual([patch])
    const page = event(`sed -n '1,50p' ${patch}`, text('diff', 50))
    expect(codexTools(page, where).truncatedReviewInput).toBeUndefined()
    const source = event('cat src/big.ts', text('big', 50))
    expect(codexTools(source, where).truncatedReviewInput).toBeUndefined()
  })

  it('compares the part of a truncated output that is there', () => {
    const big = text('big', 200)
    expect(reads('cat src/big.ts', big.slice(0, 1000))).toStrictEqual(['src/big.ts'])
    expect(reads('cat src/big.ts', `${big.slice(0, 1000)}changed`)).toStrictEqual([])
    // A short start could belong to any file, so it is not enough.
    expect(reads('cat src/big.ts', big.slice(0, 40))).toStrictEqual([])
  })

  it('counts nothing for empty output, an empty file or a different file name with equal output', () => {
    expect(reads('cat src/empty.ts', '')).toStrictEqual([])
    expect(reads('cat src/a.ts', '')).toStrictEqual([])
    expect(reads('cat src/b.ts', text('a', 8))).toStrictEqual([])
  })

  it('refuses a missing selected skill but ignores a missing optional context file', () => {
    const contextFile = join(root, 'missing.md')
    const request = {
      prompt: '',
      contextFile,
      stagedSkills: new Map([[join(root, 'SKILL.md'), 'team:missing']]),
    }
    expect(inlineContext(request).context).toEqual([])
    const rules = {
      out: root,
      skills: [{ name: 'team:missing', file: join(root, 'SKILL.md') }],
      selected: 1,
    }
    expect(() => inlineContext({ ...request, rules })).toThrow(HarnessRefusal)
    expect(() => inlineContext({ ...request, rules: { ...rules, skills: [] } })).toThrow(
      HarnessRefusal,
    )
  })

  it.each([50_000, 50_001])('shares the prompt budget with a %i-byte second index', (size) => {
    const run = mkdtempSync(join(root, 'indexes-'))
    const stage = (name: string, text: string) => {
      mkdirSync(join(run, name))
      const path = join(run, name, 'INDEX.md')
      writeFileSync(path, text)
      return { path, text }
    }
    const first = stage('incoming', 'é'.repeat(125_000))
    const second = stage('since', 'b'.repeat(size))
    const stale = stage('stack-old', 's'.repeat(45_000))
    const rules = stage('rules', 'r'.repeat(44_000))
    const skills = stage('rule-skills', 'k'.repeat(44_000))
    const prompt = [first, second, rules, skills].map((file) => `\`${file.path}\``).join('\n')
    const { context, instructions } = inlineContext({ prompt, addDirs: [run] })
    expect(instructions.join(' ')).not.toContain(stale.path)
    const reread = (file: typeof first) =>
      codexTools(event(`cat ${file.path}`, file.text), { cwd: where.cwd, addDirs: [run], context })
    expect(reread(first).truncatedReviewInput).toBeUndefined()
    if (size === 50_000) {
      expect(instructions).toContain(JSON.stringify([first, second]))
      expect(reread(second).truncatedReviewInput).toBeUndefined()
    } else {
      expect(instructions).toContain(JSON.stringify([first]))
      expect(instructions.join(' ')).toContain(second.path)
      expect(instructions.join(' ')).toContain('under 40,000 bytes')
      expect(instructions.join(' ')).not.toContain(second.text)
      expect(reread(second).truncatedReviewInput).toBe(true)
    }
  })

  it('still warns for different content or a second input when context was supplied', () => {
    const path = join(root, 'run', 'review-context.md')
    const patch = join(root, 'run', 'diff.patch')
    const text = 'x'.repeat(43_856)
    const location = { ...where, context: [{ path, text }] }
    writeFileSync(path, text)
    writeFileSync(patch, text)
    expect(codexTools(event(`cat ${patch}`, text), location).truncatedReviewInput).toBe(true)
    expect(
      codexTools(event(`cat ${path} ${patch}`, text + '\n' + text), location).truncatedReviewInput,
    ).toBe(true)
    expect(
      codexTools(event(`cat ${path}`, text.slice(0, 500)), location).truncatedReviewInput,
    ).toBe(true)
    writeFileSync(path, text + 'changed')
    expect(codexTools(event(`cat ${path}`, text), location).truncatedReviewInput).toBe(true)
    expect(codexTools(event(`cat ${path}`, text + 'changed'), location).truncatedReviewInput).toBe(
      true,
    )
  })

  it('checks the file after shell startup diagnostics and still logs all bytes', () => {
    const warning = 'Failed to create stream fd: Operation not permitted\n'
    const output = warning.repeat(2) + text('context', 3)
    const path = join(root, 'run', 'context.md')
    const tools = codexTools(event(`cat ${path}`, output), where)
    expect(tools.reads).toEqual([path])
    expect(tools.commandOutputBytes).toEqual([Buffer.byteLength(output)])
  })

  it('names a run directory file by its absolute path', () => {
    expect(reads(`cat ${where.addDirs[0]}/context.md`, text('context', 3))).toStrictEqual([
      join(where.addDirs[0] as string, 'context.md'),
    ])
  })

  it('counts nothing for a failed command, a path outside the checkout, a missing file or a directory', () => {
    expect(reads('cat src/a.ts', text('a', 8), 1)).toStrictEqual([])
    expect(reads(`cat ${root}/outside.ts`, text('outside', 3))).toStrictEqual([])
    expect(reads('cat ../outside.ts', text('outside', 3))).toStrictEqual([])
    expect(
      reads(`cat src/a.ts ${root}/outside.ts`, text('a', 8) + text('outside', 3)),
    ).toStrictEqual([])
    expect(reads('cat src/gone.ts', 'cat: src/gone.ts: No such file or directory')).toStrictEqual(
      [],
    )
    expect(reads('cat src', 'cat: src: Is a directory')).toStrictEqual([])
    expect(reads('cat .', 'x')).toStrictEqual([])
  })

  it('counts nothing for a bracket glob even when the output matches one file', () => {
    expect(reads('cat src/[a].ts', text('a', 8))).toStrictEqual([])
    expect(reads('cat src/[ab].ts', 'x\n')).toStrictEqual([])
  })

  it('counts nothing for a symlink, a file behind a symlinked directory, a huge file or a FIFO', () => {
    expect(reads('cat src/link-out.ts', text('outside', 3))).toStrictEqual([])
    expect(reads('cat src/link-in.ts', text('a', 8))).toStrictEqual([])
    expect(reads('cat linkdir/a.ts', text('elsewhere', 3))).toStrictEqual([])
    expect(reads('cat src/huge.ts', 'x'.repeat(1000))).toStrictEqual([])
    expect(reads('cat src/pipe.ts', 'x')).toStrictEqual([])
  })

  it('counts a search as a search and no read', () => {
    const found = codexTools(event('rg -n line src/a.ts', 'src/a.ts:1:a line 1'), where)
    expect([found.reads, found.searches]).toStrictEqual([[], ['rg -n line src/a.ts']])
  })

  it('reads quoted words', () => {
    expect(reads("cat 'src/a.ts'", text('a', 8))).toStrictEqual(['src/a.ts'])
  })

  it.each([
    'cat',
    'cat -n src/a.ts',
    'cat src/a.ts > src/b.ts',
    'cat src/a.ts | head -2',
    'cat src/a.ts && cat src/b.ts',
    'cat "src/a.ts"b',
    "cat 'src/a.ts",
    'cat $HOME/src/a.ts',
    'cat src/*.ts',
    'cat src/{a,b}.ts',
    'cat ~/src/a.ts',
    'cat src/a\\.ts',
    'sed',
    'sed -n 1,5 src/a.ts',
    "sed -n '0p' src/a.ts",
    "sed -i 's/a/b/' src/a.ts",
    "sed -n '1,5p'",
    "sed -n '1,5p' src/a.ts src/b.ts",
    'nl src/a.ts',
    'nl -ba',
    'head',
    'head src/a.ts',
    'head 3 src/a.ts',
    'head -n x src/a.ts',
    'head -n 3',
    'tail -f src/a.ts',
    'tee src/a.ts',
  ])('ignores the ambiguous command %s', (command) => {
    expect(reads(command, text('a', 8))).toStrictEqual([])
  })
})
