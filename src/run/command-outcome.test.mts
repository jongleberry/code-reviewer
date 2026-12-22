import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { reviewCommand } from '../cli/command-review.mts'
import { runReviewCommand } from '../cli/command.mts'
import { fakeIo } from '../review/prepare-fake-io.mts'
import { processRetrier } from '../gh-cli/retry.mts'
import { HEAD, type FakeOptions } from './fake-deps.mts'
import { PULL, runWith, setup as makeFake, type Review } from './harness.mts'

const real = await vi.importActual<typeof import('../cli/command-review.mts')>(
  '../cli/command-review.mts',
)

let root: string
let stdout: string[]
let stderr: string[]

const setup = (options: Partial<FakeOptions> = {}, review: Review = {}) =>
  makeFake(root, options, review)

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-outcome-'))
  mkdirSync(join(root, 'tmp'))
  stdout = []
  stderr = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout.push(String(chunk))
    return true
  })
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderr.push(String(chunk))
    return true
  })
  vi.mocked(reviewCommand).mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('run reading the post outcome', () => {
  it('reports only a first candidate failure without holding the review', async () => {
    const crash = {
      harness: 'codex',
      model: 'x',
      failure: 'crash',
      why: 'codex failed (crash, exit 1)',
    }
    const ran = [
      { step: 'design', harness: 'claude', model: 'y', skipped: [crash] },
      {
        step: 'selection',
        harness: 'claude',
        model: 'y',
        skipped: [{ ...crash, model: 'other', failure: undefined, why: 'auth' }, crash],
      },
    ]
    const { lines } = await runWith(setup({}, { overrides: { report: { ran } } }), stdout)
    expect(lines[0]?.outcome).toBe('posted')
    expect(lines[0]?.attention).toEqual(['design: fell back from codex x (crash)'])
  })

  it('keeps the first failure when the replacement also fails', async () => {
    const failedSteps = [
      {
        step: 'selection',
        harness: 'claude',
        failure: 'timeout',
        skipped: [{ harness: 'codex', model: 'x', failure: 'unsupported_flag' }],
      },
    ]
    const { lines } = await runWith(
      setup({}, { ok: false, error: 'selection failed', failedSteps }),
      stdout,
    )
    expect(lines[0]?.attention).toEqual([
      'selection failed',
      'selection: fell back from codex x (unsupported_flag)',
    ])
  })

  it.each(['automatic', 'post-hold', 'unclear-intent', 'flagged', 'cut-short', 'partial-failure'])(
    'identifies secrets before returning a %s decision',
    async (rule) => {
      const token = 'ghp_' + 'a'.repeat(36)
      const overrides = {
        review: {
          summary: 'Check ' + token,
          ...(rule === 'unclear-intent' && {
            questions: [{ question: 'Shared?', askOf: 'author', why: 'Sets TTL.' }],
          }),
          ...(rule === 'flagged' && {
            flags: [{ kind: 'irreversible', concern: 'Drops a column.' }],
          }),
        },
        ...(rule === 'cut-short' && { context: { unread: { threads: 2, ownReview: false } } }),
        report: {
          friction: [{ step: 'verifier', kind: 'other', what: 'Note ' + token }],
          ...(rule === 'partial-failure' && { evidence: { error: 'failed', sources: [] } }),
        },
      }
      const fake = setup(
        {
          ownerConfig: {
            run: { hold: ['unclear-intent', 'flagged', 'partial-failure', 'cut-short'] },
          },
        },
        { overrides },
      )
      if (rule === 'post-hold') vi.mocked(fake.io.listFiles).mockRejectedValue(new Error('offline'))
      const { lines } = await runWith(
        fake,
        stdout,
        rule === 'post-hold' ? { ...PULL, post: 'hold' } : PULL,
      )
      const line = lines[0]!
      expect(line.outcome).toBe('held')
      expect(line.held).toEqual(
        rule === 'automatic' ? ['possible-secret'] : [rule, 'possible-secret'],
      )
      expect(line.attention.join(' ')).toContain('Keep the draft private')
      const saved = join(dirname(line.explainPath!), 'held.json')
      expect(JSON.parse(readFileSync(saved, 'utf8')).rules).toEqual(line.held)
      expect(line.friction[0]?.what).toBe('Note [REDACTED]')
      expect(JSON.stringify(line)).not.toContain(token)
      const explain = readFileSync(line.explainPath!, 'utf8')
      expect(explain).toContain('Possible secret in review 1 body')
      expect(explain).toContain('Check [REDACTED]')
      expect(explain).not.toContain(token)
      expect(fake.io.postReview).not.toHaveBeenCalled()
    },
  )

  it.each([true, false])(
    'lists inline matches and only enabled answers on hold (enabled %s)',
    async (enabled) => {
      const token = 'ghp_' + 'a'.repeat(36)
      const review = {
        findings: [
          {
            pillar: 'design',
            severity: 'low',
            title: 'Guard',
            body: 'Remove ' + token,
            path: 'a.ts',
            line: 1,
          },
        ],
        answers: [{ thread: 'T1', body: 'Avoid ' + token, at: 'a.ts:1' }],
      }
      const fake = setup({ ownerConfig: { answers: { enabled } } }, { overrides: { review } })
      vi.mocked(fake.io.listFiles).mockResolvedValue([
        { filename: 'a.ts', patch: '@@ -1 +1 @@\n+x\n' },
      ])
      const { lines } = await runWith(fake, stdout, { ...PULL, post: 'hold' })
      const explain = readFileSync(lines[0]!.explainPath!, 'utf8')
      expect(explain).toContain('Possible secret in review 1 inline 1')
      expect(explain.includes('Possible secret in answer 1')).toBe(enabled)
      expect(explain).not.toContain(token)
      expect(fake.io.postReview).not.toHaveBeenCalled()
    },
  )

  it.each(['offline', 'inline', 'off-diff'])(
    'checks suggestion-only matches with %s placement',
    async (placement) => {
      const token = 'ghp_' + 'a'.repeat(36)
      const review = {
        findings: [
          {
            pillar: 'design',
            severity: 'low',
            title: 'Guard',
            body: 'Replace this line.',
            path: 'a.ts',
            line: 1,
            suggestion: 'replace ' + token,
          },
        ],
      }
      const fake = setup({}, { overrides: { review } })
      const files = vi.mocked(fake.io.listFiles)
      if (placement === 'offline') files.mockRejectedValue(new Error('offline'))
      else
        files.mockResolvedValue(
          placement === 'inline' ? [{ filename: 'a.ts', patch: '@@ -1 +1 @@\n+x\n' }] : [],
        )
      const { lines } = await runWith(fake, stdout, { ...PULL, post: 'hold' })
      const line = lines[0]!
      const explain = readFileSync(line.explainPath!, 'utf8')
      expect(line.held).toContain('possible-secret')
      expect(explain).toContain('replace [REDACTED]')
      expect(explain + JSON.stringify(line)).not.toContain(token)
      expect(fake.io.postReview).not.toHaveBeenCalled()
    },
  )

  it('scans the untruncated inline body when placement is unavailable', async () => {
    const token = 'ghp_' + 'a'.repeat(36)
    const review = {
      findings: [
        {
          pillar: 'design',
          severity: 'low',
          title: 'Guard',
          body: 'x '.repeat(33000) + 'tail ' + token,
          path: 'a.ts',
          line: 1,
        },
        { pillar: 'design', severity: 'low', title: 'General', body: 'No location.' },
      ],
    }
    const fake = setup({}, { overrides: { review } })
    vi.mocked(fake.io.listFiles).mockRejectedValue(new Error('offline'))
    const { lines } = await runWith(fake, stdout, { ...PULL, post: 'hold' })
    expect(lines[0]!.held).toContain('possible-secret')
    const explain = readFileSync(lines[0]!.explainPath!, 'utf8')
    expect(explain).toContain('tail [REDACTED]')
    expect(explain).not.toContain(token)
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })

  it('carries the confirmed review ids', async () => {
    const fake = setup()
    const { code, lines } = await runWith(fake, stdout)
    expect(code).toBe(0)
    expect(lines[0]).toMatchObject({
      reviewIds: [1],
      reviewUrl: 'https://github.example/review/1',
      attention: [],
    })
  })

  it('posts a forced re-review of a head this reviewer already posted', async () => {
    const fake = setup()
    expect((await runWith(fake, stdout)).code).toBe(0)
    expect(fake.io.postReview).toHaveBeenCalledOnce()
    stdout.length = 0
    expect((await runWith(fake, stdout, { ...PULL, force: true })).code).toBe(0)
    expect(fake.io.postReview).toHaveBeenCalledTimes(2)
  })

  function skipPlan(authMode: 'app' | 'gh') {
    const fake = setup({
      authMode,
      ownerConfig: {
        plan: { authors: [{ login: 'dev', review: 'skip' }] },
        run: { rules: { 'unclear-intent': false }, hold: ['not-app-identity'] },
      },
    })
    vi.mocked(reviewCommand).mockImplementation(real.reviewCommand)
    fake.deps.createPrepareIo.mockReturnValue(fakeIo())
    fake.deps.references.mockReturnValue(
      join(import.meta.dirname, '..', 'review', 'run', 'fixtures', 'references'),
    )
    return fake
  }

  it('holds a skip plan without submitting a review and explains how to post it', async () => {
    const fake = skipPlan('app')
    const { code, lines } = await runWith(fake, stdout, { ...PULL, post: 'hold' })
    expect(fake.io.postReview).not.toHaveBeenCalled()
    expect(lines[0]).toMatchObject({ outcome: 'held', mode: 'skip', held: ['post-hold'] })
    expect(code).toBe(10)
    expect(lines[0]?.postCommand).toContain(
      `code-reviewer skip --repo acme/widgets --pr 4 --head-sha ${HEAD} --reason 'Pull request by dev`,
    )
    expect(fake.labels).toEqual(['final-review:held'])
  })

  it('refuses to post a manual skip on a newer head', async () => {
    const fake = setup()
    fake.io.headSha.mockResolvedValue('b'.repeat(40))
    const code = await runReviewCommand(
      ['skip', '--repo', 'acme/widgets', '--pr', '4', '--head-sha', HEAD, '--reason', 'Docs only'],
      fake.deps,
    )
    expect(code).toBe(2)
    expect(stderr.join('')).toContain('re-review the new head')
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })

  it('replans a held skip if the head moves during preparation', async () => {
    const fake = skipPlan('app')
    const prepare = fakeIo()
    const commits = prepare.pullCommits.getMockImplementation()!
    prepare.pullCommits.mockImplementationOnce(async (...args) => {
      fake.io.headSha.mockResolvedValueOnce('b'.repeat(40))
      return commits(...args)
    })
    fake.deps.createPrepareIo.mockReturnValue(prepare)
    const { lines } = await runWith(fake, stdout, { ...PULL, post: 'hold' })
    expect(prepare.pullCommits).toHaveBeenCalledTimes(2)
    expect(lines[0]?.outcome).toBe('held')
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })

  it('reports a failed label change while holding a skip plan', async () => {
    const fake = skipPlan('app')
    fake.labelIo.add.mockImplementation(async (labels) => {
      if (labels.includes('final-review:held')) throw new Error('cannot set hold')
      fake.labels.push(...labels)
    })
    const { lines } = await runWith(fake, stdout, { ...PULL, post: 'hold' })
    expect(lines[0]?.problems.join(' ')).toContain('cannot set hold')
    expect(lines[0]?.problems).toContain('acme.json run rules: removed setting, ignored; delete it')
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })

  it.each(['app', 'gh'] as const)('reports a skip plan posted via %s', async (authMode) => {
    const fake = skipPlan(authMode)
    const { code, lines } = await runWith(fake, stdout)
    const line = lines[0]!
    expect(line).toMatchObject({ outcome: 'posted', verdict: 'Skipped', mode: 'skip' })
    expect(fake.io.postReview).toHaveBeenCalledOnce()
    expect(line.attention).toEqual(authMode === 'gh' ? ['calls use the local gh login'] : [])
    expect(code).toBe(0)
    expect(line.problems).toEqual([
      'acme.json run rules: removed setting, ignored; delete it',
      'acme.json run hold.not-app-identity: removed setting, ignored; delete it',
    ])
    expect(line.reason).toContain('skipped')
  })

  it('posts with the local login and reports open questions and hold flags by default', async () => {
    const path = 'src/Widgets/PaymentFlow/QuickExport-V2/BuildSummary'
    const review = {
      questions: [{ question: 'Shared?', askOf: 'author', why: 'Sets TTL.' }],
      flags: [
        { kind: 'design', action: 'hold', concern: 'Shared cache.', where: path + ':7' },
        { kind: 'design', action: 'hold', concern: 'No expiry.' },
        { kind: 'trade-off', action: 'notify', concern: 'More memory.' },
      ],
    }
    const fake = setup({ authMode: 'gh' }, { overrides: { review } })
    vi.mocked(fake.io.listFiles).mockResolvedValue([{ filename: path, patch: '@@ -1 +1 @@\n+x\n' }])
    const { lines } = await runWith(fake, stdout)
    expect(lines[0]?.outcome).toBe('posted')
    expect(lines[0]?.attention).toEqual([
      'calls use the local gh login',
      'unclear-intent: 1 open question(s) need an answer',
      'flagged: 2 flag(s): design',
      `flag design (${path}:7): Shared cache.`,
      'flag design: No expiry.',
      'flag trade-off: More memory.',
    ])
  })

  it('masks secrets quoted only in posted flag concerns and locations', async () => {
    const token = 'ghp_' + 'a'.repeat(36)
    const flags = [
      { kind: 'design', action: 'hold', concern: 'Remove ' + token },
      { kind: 'trade-off', action: 'notify', where: token, concern: 'Check logs.' },
    ]
    const fake = setup({}, { overrides: { review: { flags } } })
    const { lines } = await runWith(fake, stdout)
    expect(lines[0]?.outcome).toBe('posted')
    expect(lines[0]?.attention).toEqual([
      'flagged: 1 flag(s): design',
      'flag design: Remove [REDACTED]',
      'flag trade-off ([REDACTED]): Check logs.',
    ])
  })

  it('holds a review with a flag, reports it in the JSON line, and does not post', async () => {
    const flags = [{ kind: 'irreversible', concern: 'Drops a column.' }]
    const fake = setup(
      { ownerConfig: { run: { hold: ['flagged'] } } },
      { overrides: { review: { flags } } },
    )
    const { code, lines } = await runWith(fake, stdout)
    expect(code).toBe(10)
    expect(lines[0]).toMatchObject({ outcome: 'held', held: ['flagged'], flags: ['irreversible'] })
    expect(lines[0]?.attention).toEqual(['flagged: 1 flag(s): irreversible'])
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })

  it('posts a review whose flags only notify, and reports each in attention', async () => {
    const flags = [
      { kind: 'trade-off', action: 'notify', concern: 'Slower build.', where: 'ci.yml:3' },
      { kind: 'architecture', action: 'notify', concern: 'New queue.' },
    ]
    const fake = setup(
      { ownerConfig: { run: { hold: ['flagged'] } } },
      { overrides: { review: { flags } } },
    )
    const { code, lines } = await runWith(fake, stdout)
    expect(code).toBe(0)
    expect(lines[0]).toMatchObject({
      outcome: 'posted',
      flags: ['trade-off', 'architecture'],
      attention: ['flag trade-off (ci.yml:3): Slower build.', 'flag architecture: New queue.'],
    })
    expect(fake.io.postReview).toHaveBeenCalledOnce()
  })

  it('holds for the hold flag and still lists the notify flag', async () => {
    const flags = [
      { kind: 'irreversible', action: 'hold', concern: 'Drops a column.' },
      { kind: 'design', action: 'notify', concern: 'Odd.' },
    ]
    const fake = setup(
      { ownerConfig: { run: { hold: ['flagged'] } } },
      { overrides: { review: { flags } } },
    )
    const { code, lines } = await runWith(fake, stdout)
    expect(code).toBe(10)
    expect(lines[0]?.attention).toEqual(['flagged: 1 flag(s): irreversible', 'flag design: Odd.'])
  })

  it('reports a review whose read-back failed as posted, with the warnings to look at', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementation(async () => {
      vi.mocked(fake.io.listReviews).mockRejectedValue(new Error('read failed'))
      return 'https://github.example/review/9'
    })
    const { code, lines } = await runWith(fake, stdout)
    expect(code).toBe(0)
    expect(lines[0]?.reviewIds).toEqual([])
    expect(lines[0]?.problems).toEqual(['the review was not confirmed on the pull request'])
    expect(lines[0]?.attention.join(' ')).toContain('could not be confirmed')
  })

  it('keeps a wording warning out of attention on a posted review', async () => {
    const fake = setup({}, { overrides: { review: { summary: 'Fine. '.repeat(260) } } })
    const { code, lines } = await runWith(fake, stdout)
    expect(code).toBe(0)
    expect(vi.mocked(fake.io.postReview).mock.calls[0]?.[0].body.length).toBeGreaterThan(1200)
    expect(lines[0]?.attention).toEqual([])
  })

  it.each([
    ['a submitted review missing from the list', true],
    ['a failed post that cannot be checked for', false],
  ])('fails without inviting a second review for %s', async (_name, missing) => {
    const fake = setup({ unconfirmed: missing })
    if (!missing) {
      vi.mocked(fake.io.postReview).mockImplementation(async () => {
        vi.mocked(fake.io.listReviews).mockRejectedValue(new Error('read failed'))
        throw new Error('HTTP 502: Bad Gateway')
      })
    }
    const { code, lines } = await runWith(fake, stdout)
    expect(code).toBe(13)
    expect(lines[0]?.reason).toContain('may or may not have posted; look at the pull request')
    expect(lines[0]?.postCommand).toBeNull()
    expect(fake.labels).toEqual([])
    stdout.length = 0
    vi.mocked(fake.io.listReviews).mockReset().mockResolvedValue([])
    const again = await runWith(fake, stdout)
    expect(again.code).toBe(11)
    expect(again.lines[0]?.reason).toContain('an unposted review of this head waits in')
    expect(vi.mocked(reviewCommand)).toHaveBeenCalledOnce()
  })
})

describe('run --max-cost and --quiet', () => {
  it('hands both flags to the review, and neither when not given', async () => {
    await runWith(setup(), stdout, { ...PULL, 'max-cost': '2.5', quiet: true })
    expect(vi.mocked(reviewCommand).mock.calls[0]?.[0]).toMatchObject({
      'max-cost': '2.5',
      quiet: true,
    })
    vi.mocked(reviewCommand).mockClear()
    await runWith(setup(), stdout)
    const passed = vi.mocked(reviewCommand).mock.calls[0]?.[0] as object
    expect(passed).not.toHaveProperty('max-cost')
    expect(passed).not.toHaveProperty('quiet')
  })

  it.each(['0', '-1', 'lots'])('refuses --max-cost %s before anything is claimed', async (cost) => {
    const fake = setup()
    const { code, lines } = await runWith(fake, stdout, { ...PULL, 'max-cost': cost })
    expect(code).toBe(12)
    expect(lines[0]?.reason).toBe('--max-cost must be a number of US dollars greater than 0.')
    expect(vi.mocked(reviewCommand)).not.toHaveBeenCalled()
  })
})

describe('run and GitHub retries', () => {
  it('keeps the retry warning on stderr and stdout to one JSON line', async () => {
    const fake = setup({ plugins: [] })
    processRetrier.stats.retries = 2
    await expect(
      runReviewCommand(['run', '--repo', 'acme/widgets', '--pr', '4'], fake.deps),
    ).resolves.toBe(12)
    expect(stdout).toHaveLength(1)
    expect(JSON.parse(stdout[0] as string)).toMatchObject({ outcome: 'error', exitCode: 12 })
    expect(stderr.join('')).toContain('2 GitHub calls were retried')
  })
})
