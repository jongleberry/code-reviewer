import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { createTrackerIo } from '../tracker/io.mts'
import { explainRun } from './explain.mts'

const FIXTURES = resolve(import.meta.dirname, 'fixtures')
const io = createTrackerIo({ CODE_REVIEWER_STATE_DIR: resolve(FIXTURES, 'none') })

const explain = (name: string, fallback = {}) => explainRun(io, resolve(FIXTURES, name), fallback)

function headings(text: string): string[] {
  return text.split('\n').filter((line) => line.startsWith('#'))
}

describe('explainRun', () => {
  it.each(['', '\n-----END PRIVATE KEY-----'])(
    'keeps later findings after a key with footer %j',
    (footer) => {
      const header = '-----BEGIN ' + 'PRIVATE KEY-----'
      const data = 'A'.repeat(64)
      const summary = header + '\n' + data + footer + '\n\nKeep this explanation.'
      const dir = resolve(FIXTURES, 'full')
      const file = resolve(dir, 'review.json')
      const review = JSON.parse(io.read(file) as string)
      review.findings[0].body = [header, 'B'.repeat(64), 'Tail=='].join('\n') + footer
      const text = explainRun(
        {
          ...io,
          read: (path) => (path === file ? JSON.stringify({ ...review, summary }) : io.read(path)),
        },
        dir,
      )
      expect(text).toContain('[REDACTED]\n\nKeep this explanation.')
      expect(text).not.toContain(data)
      expect(text).toContain('> [REDACTED]')
      expect(text).not.toContain('Tail==')
      expect(text).not.toContain('B'.repeat(64))
      expect(text).not.toContain('PRIVATE KEY-----')
      expect(text).toContain('### 1. Must fix: The cache key ignores the tenant')
    },
  )

  it('explains a full review in the order a reader needs it', () => {
    expect(headings(explain('full'))).toEqual([
      '# acme/widgets#4: Cache widget lookups',
      '## What this pull request does',
      '## Verdict: Request Changes',
      '## Findings (3)',
      '### 1. Must fix: The cache key ignores the tenant',
      '### 2. High priority, non-blocking: Cached widgets are never invalidated',
      '### 3. Minor: Typo in the cache log message',
      '## Open questions',
      '## Notes',
      '## Depends on',
      '## What was checked, and what was not',
      '## Cost',
    ])
  })

  it('gives the verdict, its one reason, and each finding as claim, location and fix', () => {
    const text = explain('full')
    expect(text).toContain(
      'https://github.com/acme/widgets/pull/4 · head 1111111 · This was a full review.',
    )
    expect(text).toContain('Adds an in-memory cache in front of the widget lookup')
    expect(text).toContain(
      '## Verdict: Request Changes\n\nMust fix: The cache key ignores the tenant.',
    )
    expect(text).toContain('Where: `src/cache.mts:42`')
    expect(text).toContain('Where: `src/cache.mts:10-24`')
    expect(text).toContain('> Include the tenant id in the key:\n>\n> ```suggestion')
  })

  it('says what the checks against real data concluded and what a later pull request fixes', () => {
    const text = explain('full')
    expect(text).toContain('The data agrees with this finding. Two tenants requested widget 7')
    expect(text).toContain('The data contradicts this finding, so treat it with care.')
    expect(text).not.toContain('The data agrees with this finding. The logs')
    expect(text).toContain('A later pull request in the stack, #5, already fixes this.')
  })

  it('lists open questions whether they are strings or objects, and drops other shapes', () => {
    const text = explain('full')
    expect(text).toContain(
      '- Should the cache be shared between processes?\n- Who clears it on deploy?\n',
    )
    expect(text).not.toContain('- 7')
  })

  it('shows who each question is for and why it matters, and why that makes the verdict Comment', () => {
    const text = explain('asked')
    expect(text).toContain('## Verdict: Comment')
    expect(text).toContain('The author has an open question to answer. That means Comment.')
    expect(text).toContain(
      'a blocking problem means Request Changes; otherwise an open question for the author means Comment; otherwise Approve.',
    )
    expect(text).toContain(
      '- For whoever owns the product decision: Is the v1 endpoint still called by anyone?\n  Why it matters: If it is, removing it breaks those callers.\n- For the author: Should retries stop after the first 4xx?\n  Why it matters: It decides whether the loop can run forever.',
    )
  })

  it('shows flags as their own section, and none when there are none', () => {
    const render = (review: object) =>
      explainRun(
        {
          ...io,
          read: (path) => (path === '/run/review.json' ? JSON.stringify(review) : undefined),
        },
        '/run',
      )
    const text = render({
      findings: [],
      flags: [
        { kind: 'irreversible', concern: 'Drops the column.', where: 'db/0042.sql:3' },
        { kind: 'design', action: 'notify', concern: 'Odd layering.' },
        { kind: 'not-a-kind', concern: 'ignored' },
      ],
    })
    expect(text).toContain(
      '## Flags\n\nA flag is a concern only a person can settle. A `hold` flag makes `run --post auto` hold the review; a `notify` flag lets it post and tells a person.\n\n- `irreversible` (db/0042.sql:3), hold: Drops the column.\n- `design`, notify: Odd layering.\n\n',
    )
    expect(text).not.toContain('not-a-kind')
    expect(render({ findings: [] })).not.toContain('## Flags')
  })

  it('explains blockers and author questions independently of high findings', () => {
    expect(explain('full')).toContain('A blocking problem means Request Changes.')
    const files: Record<string, string> = {
      '/run/review.json': JSON.stringify({
        summary: 's',
        findings: [{ severity: 'high', title: 'Leaks a handle', body: 'b' }],
        questions: [{ question: 'Q?', askOf: 'author', why: 'W' }],
      }),
    }
    const text = explainRun({ ...io, read: (path) => files[path] }, '/run')
    expect(text).toContain('The author has an open question to answer. That means Comment.')
    const bare = explainRun(
      {
        ...io,
        read: (path) =>
          path === '/run/review.json'
            ? '{"findings":[{"severity":"high","title":"T","body":""}]}'
            : undefined,
      },
      '/run',
    )
    expect(bare).toContain('## Verdict: Approve')
  })

  it('keeps product questions and pre-existing blockers out of the approval reason', () => {
    const review = JSON.stringify({
      findings: [{ severity: 'blocking', title: 'Old', body: 'b', preExisting: true }],
      questions: [{ question: 'Rollout?', askOf: 'product', why: 'Timing' }],
    })
    const text = explainRun(
      { ...io, read: (path) => (path === '/run/review.json' ? review : undefined) },
      '/run',
    )
    expect(text).toContain('## Verdict: Approve\n\nNo blocking problem was found')
    expect(text).toContain('Pre-existing, non-blocking: Old')
  })

  it('treats a legacy question without a recipient as an author question', () => {
    const review = JSON.stringify({ questions: ['Is v1 still used?'] })
    const text = explainRun(
      { ...io, read: (path) => (path === '/run/review.json' ? review : undefined) },
      '/run',
    )
    expect(text).toContain('## Verdict: Comment')
  })

  it('preserves a saved Comment on a high finding under the earlier policy', () => {
    const files: Record<string, string> = {
      '/run/review.json': JSON.stringify({
        findings: [{ severity: 'high', title: 'Old', body: 'b' }],
      }),
      '/run/report.json': JSON.stringify({ verdict: 'Comment' }),
    }
    expect(explainRun({ ...io, read: (path) => files[path] }, '/run')).toContain(
      '## Verdict: Comment\n\nThe saved review recorded Comment without an open author question.',
    )
  })

  it('derives Approve from review.json alone when it records unreviewed files but no findings', () => {
    const files: Record<string, string> = {
      '/run/review.json': JSON.stringify({ findings: [], unreviewed: { count: 1, total: 3 } }),
    }
    expect(explainRun({ ...io, read: (path) => files[path] }, '/run')).toContain(
      '## Verdict: Approve',
    )
  })

  it('falls back to the questions in report.json when review.json has none', () => {
    const files: Record<string, string> = {
      '/run/review.json': JSON.stringify({ summary: 's', findings: [] }),
      '/run/report.json': JSON.stringify({
        verdict: 'Comment',
        questions: [{ question: 'From the report?', askOf: 'author', why: 'Because.' }],
      }),
    }
    const text = explainRun({ ...io, read: (path) => files[path] }, '/run')
    expect(text).toContain('- For the author: From the report?\n  Why it matters: Because.')
    const empty: Record<string, string> = {
      ...files,
      '/run/review.json': JSON.stringify({ findings: [], questions: [] }),
    }
    expect(explainRun({ ...io, read: (path) => empty[path] }, '/run')).toContain(
      '## Open questions\n\nNone.',
    )
  })

  it('lists a step the completion pass did not finish for as cut off, not as reviewed', () => {
    const report = {
      verdict: 'Approve',
      pillars: ['rules', 'design', 'focus', 'guard', 'history'].map((pillar) => ({ pillar })),
      incomplete: {
        reasons: [
          { pillar: 'design', kind: 'timeout', detail: 'd' },
          { pillar: 'focus', kind: 'unfinished', detail: 'd' },
          { pillar: 'guard', kind: 'too-large', detail: 'd' },
        ],
        recovered: [{ pillar: 'history', kind: 'timeout', detail: 'd' }],
      },
    }
    const files: Record<string, string> = { '/run/report.json': JSON.stringify(report) }
    const text = explainRun({ ...io, read: (path) => files[path] }, '/run')
    expect(text).toContain('- Reviewed for: rules, guard, history.')
    expect(text).toContain('- Cut off and not re-read: design, focus.')
  })

  it('says when a verdict was posted as a different review event, and why', () => {
    const head = '1'.repeat(40)
    const posted = (event: string, downgraded: string | null) =>
      JSON.stringify({
        repo: 'acme/widgets',
        pr: 4,
        head,
        state: 'posted',
        event,
        downgraded,
      }) + '\n'
    const withRows = (text: string) =>
      explainRun(
        { ...io, read: (path) => (path.endsWith('reviews.jsonl') ? text : io.read(path)) },
        resolve(FIXTURES, 'full'),
      )
    expect(withRows(posted('COMMENT', 'self-review'))).toContain(
      "On GitHub this was posted as a plain comment because the pull request is the reviewer's own, and GitHub does not let an account approve or request changes on its own pull request. The verdict above is still the reviewer's real conclusion.",
    )
    expect(withRows(posted('COMMENT', 'identity-unknown'))).toContain('could not confirm who wrote')
    expect(withRows(posted('COMMENT', 'rejected'))).toContain('GitHub refused the verdict')
    expect(withRows(posted('COMMENT', 'other'))).toContain('because other.')
    expect(withRows(posted('APPROVE', null))).toContain('posted as APPROVE.')
    expect(withRows(posted('COMMENT', null))).toContain('posted as a plain comment.')
    expect(withRows(posted('REQUEST_CHANGES', null))).not.toContain('On GitHub this was posted')
    expect(explain('full')).not.toContain('On GitHub this was posted')
  })

  it('lists the review notes, such as a dead base branch, and drops other shapes', () => {
    const text = explain('full')
    expect(text).toContain('## Notes\n\n- Base branch `feat/parent` was merged in #3')
    expect(text).not.toContain('- 9')
  })

  it('lists what the change depends on, keeping entries that lack a reason or state', () => {
    expect(explain('full')).toContain(
      '## Depends on\n\n- #3 (open): This pull request is stacked on it.\n- billing service (unknown): \n- legacy (unknown): x',
    )
    expect(explain('full')).not.toContain('- 7')
  })

  it('says what was not checked: failed and skipped areas, blocked sources, the stack', () => {
    const text = explain('full')
    expect(text).toContain('- Reviewed for: correctness, design.')
    expect(text).toContain(
      '- Not reviewed, rules: The run failed twice: timed out after 30 minutes',
    )
    expect(text).toContain('- Not reviewed, history: No reverts found.')
    expect(text).toContain('- Could not check against metrics: No credentials were configured.')
    expect(text).toContain('- Could not check against tickets\n')
    expect(text).toContain('- Findings were checked against 1 source(s) of real data.')
    expect(text).toContain('- Older resolved or hidden review history was not read.')
    expect(text).toContain('- This is pull request 2 of 3 in a stack')
    expect(text).toContain('$3.01 to produce this review.')
  })

  it('uses no process jargon a reader cannot act on', () => {
    expect(explain('full')).not.toMatch(/pillar|verifier|run directory|plan\.json/iu)
  })

  it('explains from review.json alone, deriving the verdict and leaving gaps stated', () => {
    const text = explain('review-only', { repo: 'acme/widgets', pr: 3, title: 'Rename things' })
    expect(headings(text)[0]).toBe('# acme/widgets#3: Rename things')
    expect(text).toContain(
      '## Verdict: Approve\n\nNo blocking problem was found, and no question is open for the author. That means Approve.',
    )
    expect(text).toContain(
      '### 1. Worth fixing: Name does not match behavior\n\nWhere: `src/a.mts`\n\nThe reviewer gave no further explanation.',
    )
    expect(text).toContain('## Findings (1)')
    expect(text).toContain('No description of the change was recorded.')
    expect(text).toContain('No record of what was checked.')
    expect(text).toContain('Not recorded.')
  })

  it('names the pull request generically when nothing says which it is', () => {
    expect(headings(explain('review-only'))[0]).toBe('# Pull request')
    expect(headings(explain('review-only', { repo: 'acme/widgets', pr: 3, title: null }))[0]).toBe(
      '# acme/widgets#3',
    )
  })

  it('reads the stack and the follow-up mode from stack.json and plan.json when there is no report', () => {
    const text = explain('stack-file')
    expect(headings(text)[0]).toBe('# Pull request: Second step')
    expect(text).toContain(
      'head 2222222 · This was a follow-up review of the changes since the last review.',
    )
    expect(text).toContain('This is pull request 1 of 2 in a stack')
    expect(text).toContain('Its base branch `feature/old` is not the default branch')
    expect(text).toContain('A later pull request in the stack, #7, already fixes this.')
  })

  it('reads evidence, skipped areas and a failed check from report.json alone', () => {
    const text = explain('report-evidence')
    expect(text).toContain('This was a light review, with fewer checks than a full one.')
    expect(text).toContain('## Verdict: Approve')
    expect(text).toContain('- Not reviewed, history: No reverts found.')
    expect(text).toContain('- The check against real data failed: the run failed twice')
    expect(text).not.toContain('checked against 1 source')
    expect(text).toContain('$0.05 to produce this review.')
  })

  it('leaves the cost out when a report is too thin to total', () => {
    const text = explain('thin')
    expect(text).toContain('## Verdict: not recorded')
    expect(text).toContain('Not recorded.')
  })

  it('says a skipped pull request was not reviewed, and why', () => {
    expect(explain('skipped')).toBe(
      [
        '# acme/widgets#10: Fix README typo',
        'https://github.com/acme/widgets/pull/10 · head 6666666',
        '## Verdict',
        'Nothing was reviewed: Only documentation changed.',
      ].join('\n\n') + '\n',
    )
  })

  it('explains files that leave out most fields without inventing details', () => {
    const text = explain('sparse')
    expect(text).toContain('### 1. High priority, non-blocking: First claim')
    expect(text).toContain('The reviewer gave no further explanation.')
    expect(text).toContain('Checked against real data: The data agrees with this finding.\n')
    expect(text).not.toContain('The data contradicts')
    expect(text).toContain('- Reviewed for: unknown.')
    expect(text).toContain('- Not reviewed, unknown: no reason recorded')
    expect(text).toContain('- Could not check against unnamed\n')
  })

  it('shows what the reviewer met as its own section, and nothing when none was reported', () => {
    const render = (report: object) =>
      explainRun(
        {
          ...io,
          read: (path) =>
            path === '/run/review.json'
              ? JSON.stringify({ findings: [] })
              : path === '/run/report.json'
                ? JSON.stringify(report)
                : undefined,
        },
        '/run',
      )
    const text = render({
      friction: [
        { step: 'verifier', kind: 'tool-denied', what: 'Read of rules/INDEX.md was denied.' },
        { step: '', kind: 'other', what: 'dropped' },
      ],
    })
    expect(text).toContain(
      '## Reviewer friction\n\nWhat the reviewer itself met while making this review. It is for whoever improves the reviewer; it was not posted and changed nothing above.\n\n- `tool-denied` (verifier): Read of rules/INDEX.md was denied.\n\n',
    )
    expect(text).not.toContain('dropped')
    expect(render({})).not.toContain('Reviewer friction')
  })

  it('refuses a directory that holds no review', () => {
    expect(() => explain('nothing-here')).toThrow(/holds no review\.json or report\.json/u)
  })
})
