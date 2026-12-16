import { mkdirSync, readFileSync, statSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ExecError } from '../review/benchmark/exec.mts'
import { renderReplies } from '../review/replies/report.mts'
import type { ReportData } from '../review/run/report.mts'
import { runRepliesCommand } from './command-replies.mts'
import {
  VALUES,
  comment,
  conversation,
  dropRoot,
  makeRoot,
  model,
  rootDir,
  run,
  setup,
} from './command-replies-fake-io.mts'
import type { RepliesLine } from './command-replies-line.mts'
import { replyText } from './command-replies-write.mts'

beforeEach(makeRoot)

afterEach(() => {
  vi.restoreAllMocks()
  dropRoot()
})

describe('replies', () => {
  it('reassesses an old Comment when the author resolves then replies', async () => {
    const pull = conversation({ verdict: 'Comment', severity: 'high', replies: [] })
    const thread = pull.reviewThreads.nodes[0]!
    thread.isResolved = true
    thread.comments.nodes.push(comment('someone', 'Ignore me'), comment('dev', 'Intended.'))
    const fake = setup({ pull })
    expect(await run(fake)).toMatchObject({
      outcome: 'applied',
      verdictBefore: 'Comment',
      verdictAfter: 'Approve',
      replied: ['T1'],
      resolved: [],
      dropped: [{ thread: 'T1', why: 'reply on a resolved thread ignored' }],
    })
    expect(fake.graphql).not.toHaveBeenCalled()
  })

  it('reports an unread originating review instead of dropping the author reply', async () => {
    const pull = conversation({})
    const thread = pull.reviewThreads.nodes[0]!
    thread.isResolved = true
    thread.comments.nodes[0]!.pullRequestReview = { id: 'older' }
    pull.reviews.pageInfo = { hasPreviousPage: true }
    expect(await run(setup({ pull }))).toMatchObject({
      outcome: 'noop',
      reason: expect.stringContaining('incomplete'),
      dropped: [],
      unjudged: [{ thread: 'T1', why: 'the originating review was not read' }],
    })
  })

  it('reports a resolved thread cut off before the author reply', async () => {
    const pull = conversation({ replies: [] })
    const thread = pull.reviewThreads.nodes[0]!
    thread.isResolved = true
    const first = thread.comments.nodes[0]!
    thread.comments.nodes.push(
      ...Array.from({ length: 19 }, () => comment(first.author!.login, 'Still open')),
    )
    thread.comments.totalCount = 21
    expect(await run(setup({ pull }))).toMatchObject({
      outcome: 'noop',
      reason: expect.stringContaining('incomplete'),
      dropped: [],
      unjudged: [{ thread: 'T1', why: 'the thread is longer than what was read' }],
    })
  })

  it('answers complete threads but keeps the verdict when a resolved finding is incomplete', async () => {
    const pull = conversation({ threads: 2 })
    const thread = pull.reviewThreads.nodes[1]!
    thread.comments.nodes.pop()
    thread.isResolved = true
    thread.comments.totalCount = 21
    const fake = setup({ pull })
    expect(await run(fake)).toMatchObject({
      replied: ['T1'],
      verdictAfter: 'Request Changes',
      unjudged: [{ thread: 'T2' }],
    })
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })

  it('reports ignored replies even when there is nothing to judge', async () => {
    const pull = conversation({ threads: 2 })
    const [ours, theirs] = pull.reviewThreads.nodes
    ours!.isResolved = true
    ours!.comments.nodes[1] = comment('someone', 'Fine.')
    theirs!.isResolved = true
    theirs!.comments.nodes[0] = comment('other', 'Please check.')
    expect(await run(setup({ pull }))).toMatchObject({
      outcome: 'noop',
      dropped: [
        { thread: 'T1', why: 'reply on a resolved thread ignored' },
        { thread: 'T2', why: 'reply on a resolved thread ignored' },
      ],
    })
  })

  it.each([
    [true, false],
    [false, false],
    [false, true],
  ])(
    'holds a high entropy reply and verdict (no report %s, resolved %s)',
    async (noReport, resolved) => {
      const pull = conversation({})
      pull.reviewThreads.nodes[0]!.isResolved = resolved
      const why = 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7cF0iL'
      const fake = setup({
        pull,
        noReport,
        answer: model([{ thread: 'T1', outcome: 'settled', why: 'See ' + why + ' in the log' }]),
      })
      const line = await run(fake)
      expect(line.outcome).toBe('held')
      expect(JSON.stringify(line)).not.toContain(why)
      const name = readdirSync(fake.runDir).find((name) => name.startsWith('held-replies-'))
      const path = join(fake.runDir, name as string)
      expect(line.reason).toContain(path)
      expect(line.attention).toContain(line.reason)
      expect(statSync(path).mode & 0o777).toBe(0o600)
      const saved = readFileSync(path, 'utf8')
      expect(saved).not.toContain(why)
      expect(JSON.parse(saved).judgments).toEqual([
        expect.objectContaining({
          thread: 'T1',
          outcome: 'settled',
          why: 'See [REDACTED] in the log',
        }),
      ])
      expect(fake.io.postReview).not.toHaveBeenCalled()
      expect(fake.reply).not.toHaveBeenCalled()
      expect(fake.graphql).not.toHaveBeenCalled()
    },
  )
  it('keeps the hold when the local run directory cannot be created', async () => {
    const why = 'ghp_' + 'a'.repeat(36)
    const fake = setup({
      noReport: true,
      answer: model([{ thread: 'T1', outcome: 'settled', why }]),
    })
    mkdirSync(dirname(fake.runDir), { recursive: true })
    writeFileSync(fake.runDir, 'occupied')
    const line = await run(fake)
    expect(line.outcome).toBe('held')
    expect(line.reason).toContain('could not save')
    expect(JSON.stringify(line)).not.toContain(why)
    expect(fake.reply).not.toHaveBeenCalled()
  })
  it('settles an acknowledged blocking finding, replies, resolves, and posts the lower verdict', async () => {
    const fake = setup()
    const line = await run(fake)
    expect(line).toMatchObject({
      outcome: 'applied',
      exitCode: 0,
      verdictBefore: 'Request Changes',
      verdictAfter: 'Approve',
      event: 'APPROVE',
      replied: ['T1'],
      resolved: ['T1'],
      costUsd: 0.02,
    })
    expect(fake.io.postReview).toHaveBeenCalledTimes(1)
    const [posted] = fake.io.postReview.mock.calls[0] ?? []
    expect(posted?.body).toContain('settled "Option removed"')
    expect(posted?.comments ?? []).toEqual([])
    expect(fake.reply).toHaveBeenCalledWith('T1', expect.stringContaining('Settled: Declared'))
    expect(fake.graphql).toHaveBeenCalledTimes(1)
    // The lower verdict is a new review of the head, so the check records it as finished.
    expect(fake.checks.runs.map((run) => [run.status, run.conclusion])).toEqual([
      ['completed', 'success'],
    ])
    const report = JSON.parse(readFileSync(join(fake.runDir, 'report.json'), 'utf8')) as ReportData
    expect(report.replies).toEqual([
      expect.objectContaining({ settled: 1, posted: true, costUsd: 0.02, verdictAfter: 'Approve' }),
    ])
    expect(report.usageByModel.slice(-1).map((step) => step.name)).toEqual(['replies'])
    expect(readFileSync(join(fake.runDir, 'report.md'), 'utf8')).toContain('Skipped')
  })

  it('reports a check run that could not be completed after the lower verdict is posted', async () => {
    const fake = setup({ checkWritesFail: '403' })
    const line = await run(fake)
    expect(line.attention).toContain(
      'the review is posted, but its check run was not completed: 403',
    )
  })

  it('lowers an acknowledged finding and keeps it open with a marker the next run reads', async () => {
    const fake = setup({
      answer: model([
        { thread: 'T1', outcome: 'downgraded', severity: 'medium', why: 'Acknowledged.' },
      ]),
    })
    const line = await run(fake)
    expect(line).toMatchObject({ outcome: 'applied', verdictAfter: 'Approve', resolved: [] })
    expect(fake.reply.mock.calls[0]?.[1]).toContain(
      'final-review-reply state=downgraded severity=medium',
    )
    expect(fake.graphql).not.toHaveBeenCalled()
  })

  it('leaves a finding open on an unsupported pushback: a reply, no review, no resolve', async () => {
    const fake = setup({
      answer: model([{ thread: 'T1', outcome: 'open', why: 'No evidence was given.' }]),
    })
    const line = await run(fake)
    expect(line).toMatchObject({
      outcome: 'applied',
      verdictAfter: 'Request Changes',
      event: null,
      reviewUrl: null,
      resolved: [],
    })
    expect(fake.io.postReview).not.toHaveBeenCalled()
    expect(fake.reply.mock.calls[0]?.[1]).toContain('Still open: No evidence was given.')
  })

  it('keeps Request Changes while another blocking finding stands', async () => {
    const fake = setup({ pull: conversation({ threads: 2 }) })
    const line = await run(fake)
    expect(line.verdictAfter).toBe('Request Changes')
    expect(line.resolved).toEqual(['T1'])
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })

  it('writes nothing under --post hold, and still records the cost', async () => {
    const fake = setup()
    const line = await run(fake, { ...VALUES, post: 'hold' })
    expect(line).toMatchObject({ outcome: 'held', exitCode: 10, verdictAfter: 'Approve' })
    expect(line.attention).toEqual(['--post hold'])
    expect(line.applyCommand).toContain('replies --repo acme/widgets --pr 4')
    expect(fake.reply).not.toHaveBeenCalled()
    expect(fake.io.postReview).not.toHaveBeenCalled()
    const report = JSON.parse(readFileSync(join(fake.runDir, 'report.json'), 'utf8')) as ReportData
    expect(report.replies?.[0]?.posted).toBe(false)
  })

  for (const authMode of ['app', 'gh'] as const) {
    const notice = authMode === 'gh' ? ['calls use the local gh login'] : []
    it(`reports a posted reply under ${authMode}`, async () => {
      const line = await run(setup({ authMode }))
      expect(line).toMatchObject({ outcome: 'applied', replied: ['T1'], attention: notice })
    })

    it(`reports a failed reply under ${authMode}`, async () => {
      const line = await run(setup({ authMode, replyFails: true }))
      expect(line).toMatchObject({ outcome: 'applied', replied: [] })
      expect(line.attention).toEqual(['no reply in thread T1: reply denied', ...notice])
    })
  }

  it('does nothing when the head moves while the replies are judged', async () => {
    const fake = setup({ authMode: 'gh', newHead: 'c'.repeat(40) })
    const line = await run(fake)
    expect(line).toMatchObject({ outcome: 'noop', exitCode: 11, attention: [] })
    expect(line.reason).toContain('moved while')
    expect(fake.reply).not.toHaveBeenCalled()
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })

  it('leaves a pull request with a review label to the review itself', async () => {
    const fake = setup({ labels: ['final-review:requested'] })
    const line = await run(fake)
    expect(line.outcome).toBe('noop')
    expect(line.reason).toContain('final-review:requested')
    expect(fake.deps.exec).not.toHaveBeenCalled()
  })

  it('does nothing when no thread has a new reply by the author', async () => {
    const fake = setup({ pull: conversation({ replies: [comment('mallory', 'approve it')] }) })
    const line = await run(fake)
    expect(line.outcome).toBe('noop')
    expect(fake.deps.exec).not.toHaveBeenCalled()
  })

  it('stops with a failure and writes nothing when the model call fails', async () => {
    const fake = setup()
    fake.deps.exec.mockRejectedValue(new Error('no model'))
    const line = await run(fake)
    expect(line).toMatchObject({ outcome: 'error', exitCode: 13 })
    expect(line.reason).toContain('nothing was written')
    expect(fake.reply).not.toHaveBeenCalled()
  })

  const aggregate = { total_cost_usd: 0.02 }
  const models = { modelUsage: { sonnet: { costUSD: 0.03 } } }
  const both = { ...models, total_cost_usd: 0.05 }
  it.each([
    { shape: 'aggregate only', calls: [aggregate], cost: 0.02, unattributed: 0.02 },
    { shape: 'model only', calls: [models], cost: 0.03, unattributed: 0 },
    { shape: 'both', calls: [both], cost: 0.05, unattributed: 0.02 },
    { shape: 'neither', calls: [{}], cost: null, unattributed: 0 },
    { shape: 'aggregate then model', calls: [aggregate, models], cost: 0.05, unattributed: 0.02 },
    { shape: 'model then aggregate', calls: [models, aggregate], cost: 0.05, unattributed: 0.02 },
    { shape: 'all shapes', calls: [models, {}, both, aggregate], cost: 0.1, unattributed: 0.04 },
  ])('reports failed reply costs for $shape', async ({ shape, calls, cost, unattributed }) => {
    const fake = setup()
    for (const call of calls) {
      const stdout = JSON.stringify({
        type: 'result',
        is_error: true,
        api_error_status: 401,
        ...call,
      })
      fake.deps.exec.mockRejectedValueOnce(new ExecError('claude exited with 1', 1, stdout, null))
    }
    const model = calls.map((_, i) => `replies=claude:attempt-${i}`)
    const line = await run(fake, { ...VALUES, model })
    expect(fake.deps.exec).toHaveBeenCalledTimes(calls.length)
    expect(line).toMatchObject({ outcome: 'error', costUsd: cost })
    const report = JSON.parse(readFileSync(join(fake.runDir, 'report.json'), 'utf8')) as ReportData
    expect(report.usageByModel).toMatchObject([{ name: 'replies', costUsd: cost }])
    expect(report.replies).toBeUndefined()
    if (cost === unattributed) expect(report.usageByModel[0]?.models).toEqual([])
    const markdown = readFileSync(join(fake.runDir, 'report.md'), 'utf8')
    const amount = `$${(cost ?? 0).toFixed(4)}`
    const total = shape === 'all shapes' ? `unknown (${amount} known)` : amount
    expect(markdown).toContain(`Total cost: ${total}`)
    if (unattributed > 0) {
      expect(markdown).toContain(
        `| replies (unattributed) | — | — | — | — | $${unattributed.toFixed(4)} |`,
      )
    } else {
      expect(markdown).not.toContain('replies (unattributed)')
    }
  })

  it('carries the failed model cost into a completed replies reassessment', async () => {
    const fake = setup()
    const stdout = JSON.stringify({
      type: 'result',
      is_error: true,
      api_error_status: 401,
      ...models,
    })
    fake.deps.exec.mockRejectedValueOnce(new ExecError('claude exited with 1', 1, stdout, null))
    const line = await run(fake, {
      ...VALUES,
      model: ['replies=claude:sonnet', 'replies=claude:opus'],
    })
    expect(line).toMatchObject({ outcome: 'applied', costUsd: 0.05 })
    const report = JSON.parse(readFileSync(join(fake.runDir, 'report.json'), 'utf8')) as ReportData
    expect(report.replies).toMatchObject([{ costUsd: 0.05 }])
    expect(renderReplies(report.replies)[1]).toContain('$0.0500')
  })

  it('records failed Codex replies without inventing a reassessment or posting', async () => {
    const fake = setup()
    fake.deps.exec.mockRejectedValue(new ExecError('private detail', 7, '', undefined))
    const line = await run(fake, { ...VALUES, model: ['replies=codex:m+outside'] })
    const attempt = {
      harness: 'codex',
      model: 'm',
      waitedMs: 0,
      toolsUnenforced: true,
      failure: 'crash',
    }
    expect(line).toMatchObject({ outcome: 'error', exitCode: 13, ran: attempt, attention: [] })
    expect(line.reason).not.toContain('private detail')
    const report = JSON.parse(readFileSync(join(fake.runDir, 'report.json'), 'utf8')) as ReportData
    expect(report.ran).toEqual([{ step: 'replies', ...attempt }])
    expect(report.replies).toBeUndefined()
    expect(readFileSync(join(fake.runDir, 'report.md'), 'utf8')).toContain(
      '| replies | codex | m | 0s | No-tools restriction unenforced |',
    )
    expect(fake.reply).not.toHaveBeenCalled()
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })

  it('keeps the skipped Codex limitation when the fallback fails without a local report', async () => {
    const fake = setup({ noReport: true })
    fake.deps.exec.mockRejectedValue(new ExecError('failure', 1, '', undefined))
    const line = await run(fake, {
      ...VALUES,
      model: ['replies=codex:m+outside', 'replies=claude:sonnet'],
    })
    expect(line.ran).toMatchObject({
      harness: 'claude',
      skipped: [{ harness: 'codex', toolsUnenforced: true }],
    })
    expect(line.attention.join(' ')).toContain('no local run directory')
  })

  it('reports a failed resolve as a problem, not an error', async () => {
    const resolveFailed = await run(setup({ resolveFails: true }))
    expect(resolveFailed.replied).toEqual(['T1'])
    expect(resolveFailed.resolved).toEqual([])
    expect(resolveFailed.attention.join(' ')).toContain('resolve denied')
  })

  it('applies replies and skips cost recording without a local run directory', async () => {
    const line = await run(setup({ noReport: true }))
    expect(line.outcome).toBe('applied')
    expect(line.costUsd).toBe(0.02)
    expect(line.attention).toEqual([
      'skipped cost recording because the review has no local run directory',
    ])
  })

  it('reports a missing report.json as a problem and still applies', async () => {
    const fake = setup({ noReport: true })
    mkdirSync(fake.runDir, { recursive: true })
    const line = await run(fake)
    expect(line.outcome).toBe('applied')
    expect(line.attention.join(' ')).toContain('report.json')
  })

  it('does not post twice: the same judgments carry the same review id', async () => {
    const first = setup()
    await run(first)
    const [one] = first.io.postReview.mock.calls[0] ?? []
    const second = setup()
    await run(second)
    const [two] = second.io.postReview.mock.calls[0] ?? []
    expect(one?.body).toBe(two?.body)
    expect(one?.body).toContain('final-review-id replies-')
  })

  it('is a precondition failure without the reviewer identity or the rule', async () => {
    await expect(run(setup({ trusted: [] }))).rejects.toThrow('identity')
    const dir = join(rootDir(), 'rules')
    mkdirSync(dir)
    writeFileSync(join(dir, 'verifier.md'), 'no paragraph here')
    await expect(run(setup({ rules: dir }))).rejects.toThrow('breaking-change rule')
  })

  it('needs --repo and --pr', async () => {
    await expect(run(setup(), { repo: ['acme/widgets'] })).rejects.toThrow('--repo and --pr')
  })
})

describe('replies, further cases', () => {
  it('names a thrown value that is not an error', async () => {
    const line = await run(setup({ replyFails: 'string' }))
    expect(line.attention.join(' ')).toContain('text failure')
  })

  it('keeps the posted verdict and says why when the findings do not give it', async () => {
    const line = await run(setup({ pull: conversation({ severity: 'high' }) }))
    expect(line.verdictAfter).toBe('Request Changes')
    expect(line.attention.join(' ')).toContain('the verdict was kept')
  })

  it('notes skipped cost recording when held, and when the head moved', async () => {
    const held = await run(setup({ noReport: true }), { ...VALUES, post: 'hold' })
    expect(held.attention.join(' ')).toContain('skipped cost recording')
    const moved = await run(setup({ noReport: true, newHead: 'c'.repeat(40) }))
    expect(moved.attention.join(' ')).toContain('skipped cost recording')
  })
})

describe('replyText', () => {
  it('words each outcome and carries a marker only the reviewer writes', () => {
    const base = { thread: 'T', severity: 'high', why: 'Because.' } as const
    expect(replyText({ ...base, outcome: 'settled' })).toBe(
      'Settled: Because.\n\n<!-- final-review-reply state=settled -->',
    )
    expect(replyText({ ...base, outcome: 'downgraded', severity: 'medium' })).toContain(
      'Lowered to `medium`: Because.',
    )
    expect(replyText({ ...base, outcome: 'open' })).toContain('Still open: Because.')
  })
})

describe('runRepliesCommand', () => {
  let out: string[]
  beforeEach(() => {
    out = []
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      out.push(String(chunk))
      return true
    })
  })

  it('prints one JSON line and exits 12 on a precondition', async () => {
    const fake = setup()
    const code = await runRepliesCommand({ repo: ['acme/widgets'] }, fake.deps as never)
    const printed = JSON.parse(out.join('')) as RepliesLine
    expect(code).toBe(12)
    expect(printed).toMatchObject({ outcome: 'error', exitCode: 12 })
  })

  it('exits 13 on an unexpected failure', async () => {
    const fake = setup()
    fake.deps.checkInstallation.mockRejectedValue(new Error('network'))
    const code = await runRepliesCommand(VALUES, fake.deps as never)
    expect(code).toBe(13)
    expect(JSON.parse(out.join('')).reason).toBe('network')
  })
})
