import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { request } from './codex-fake-io.mts'
import { boundedGrep, countArguments, GREP_BYTES } from './git-grep.mts'
import { runGitRead } from './git-read.mts'
import { gitStep } from './git-step.mts'

let root: ReturnType<typeof mkdtempDisposableSync>
let step: NonNullable<ReturnType<typeof gitStep>>

beforeAll(() => {
  root = mkdtempDisposableSync(join(tmpdir(), 'review-grep-'))
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', root.path, ...args], { stdio: 'pipe' })
  git('init', '-q')
  writeFileSync(join(root.path, 'small'), 'needle\n')
  writeFileSync(join(root.path, 'big'), `${'common '.repeat(20)}\n`.repeat(2_000))
  writeFileSync(join(root.path, 'wide'), `common\n`)
  writeFileSync(join(root.path, 'piped'), `${'pipe '.repeat(20)}\n`.repeat(800))
  for (let at = 0; at < 700; at += 1)
    writeFileSync(join(root.path, `many-${'n'.repeat(40)}-${at}`), `${'spread '.repeat(30)}\n`)
  git('add', '.')
  git(
    '-c',
    'user.name=T',
    '-c',
    'user.email=t@example.invalid',
    'commit',
    '-qm',
    'x',
    '--no-gpg-sign',
  )
  step = gitStep(request({ cwd: root.path }))!
})
afterAll(() => {
  step[Symbol.dispose]()
  root.remove()
})

const wrapper = (...args: string[]) => spawnSync(step.executable, args, { encoding: 'utf8' })

/** The wrapper in this process, so what it prints can be read. */
function read(...args: string[]) {
  let printed = ''
  const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    printed += String(chunk)
    return true
  })
  try {
    const result = runGitRead(pathToFileURL(join(dirname(step.executable), 'checkout')), args)
    return { ...result, printed }
  } finally {
    write.mockRestore()
  }
}

describe('a grep through the Git read wrapper', () => {
  it('prints matches and keeps the exit status of an ordinary search', () => {
    expect(wrapper('grep', '-n', 'needle')).toMatchObject({
      status: 0,
      stdout: 'HEAD:small:1:needle\n',
    })
    expect(wrapper('grep', 'absent')).toMatchObject({ status: 1, stdout: '' })
    expect(wrapper('grep', '-P', '(')).toMatchObject({ status: 128 })
    expect(read('grep', 'needle')).toMatchObject({ status: 0, printed: 'HEAD:small:needle\n' })
    expect(read('grep', 'absent')).toMatchObject({ status: 1, printed: '' })
  })

  it('stays quiet when a reader closes the pipe before all the matches are written', () => {
    // Over a pipe buffer (64 KiB) and under the limit, so the write is still going when `head` exits.
    const result = spawnSync('sh', ['-c', `${step.executable} grep pipe | head -c 1`], {
      encoding: 'utf8',
    })
    expect(result).toMatchObject({ status: 0, stdout: 'H', stderr: '' })
  })

  it('prints counts per file and exits apart when the matches are over the limit', () => {
    const result = wrapper('grep', '-n', '-C', '2', 'common')
    expect(result.status).toBe(3)
    expect(result.stdout).toContain(`over ${GREP_BYTES} bytes and was not printed. Narrow`)
    expect(result.stdout).toContain('Matching lines per file:\nHEAD:big:2000\nHEAD:wide:1\n')
    expect(result.stdout).not.toContain('common common')
    expect(read('grep', '-n', 'common').status).toBe(3)
  })

  it('bounds the list of counts and says how many files it leaves out', () => {
    const { status, printed } = read('grep', 'spread')
    expect(status).toBe(3)
    expect(Buffer.byteLength(printed)).toBeLessThan(21_000)
    expect(printed).toMatch(/\(\d+ more files not listed\)/u)
  })

  it('states the limit and the status in the usage note', () => {
    expect(step.note).toContain(`over ${GREP_BYTES} bytes prints match counts per file`)
    expect(step.note).toContain('exits 3')
  })
})

describe('countArguments', () => {
  it('keeps what decides a match and drops what only shapes output', () => {
    expect(
      countArguments([
        'grep',
        '-nEi',
        '-A',
        '3',
        '-B2',
        '-5',
        '--heading',
        '--invert-match',
        '-o',
        '-e',
        '-A',
        'HEAD',
        '--',
        ':(literal)src',
      ]),
    ).toStrictEqual([
      'grep',
      '-c',
      '-Ei',
      '--invert-match',
      '-e',
      '-A',
      'HEAD',
      '--',
      ':(literal)src',
    ])
  })
})

describe('boundedGrep', () => {
  const output = (stdout: string, code?: string) => ({
    pid: 0,
    output: [],
    signal: null,
    status: code === undefined ? 0 : null,
    stdout: Buffer.from(stdout),
    stderr: Buffer.from(''),
    ...(code === undefined ? {} : { error: Object.assign(new Error(code), { code }) }),
  })

  it.each([
    ['files without a match, which counting would not describe', '-L', 1],
    ['files without a match asked for in combined letters', '-iL', 1],
    ['a count that is itself too large to read', '-n', 2],
  ])('asks for a narrower search with no counts for %s', (_, option, runs) => {
    const run = vi.fn(() => output('', 'ENOBUFS'))
    let printed = ''
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      printed += String(chunk)
      return true
    })
    try {
      expect(boundedGrep(['grep', option, '-e', 'x', 'HEAD'], run).status).toBe(3)
    } finally {
      write.mockRestore()
    }
    expect(run).toHaveBeenCalledTimes(runs)
    expect(printed).toContain('Narrow the search')
    expect(printed).not.toContain('Matching lines per file')
  })

  it('passes another failure to run through', () => {
    expect(boundedGrep(['grep'], () => output('', 'ENOENT')).error).toMatchObject({
      code: 'ENOENT',
    })
  })
})
