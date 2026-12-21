import { maskSecrets } from '../review/secrets.mts'
import type { Severity } from '../review/finding.mts'
import type { ExplainFinding, ExplainQuestion, Explained } from './load.mts'
import type { ExplainFlag } from './notes.mts'
import { posted } from './posted.mts'

const ORDER: Severity[] = ['blocking', 'high', 'medium', 'low']

const WEIGHT: Record<Severity, string> = {
  blocking: 'Must fix',
  high: 'High priority, non-blocking',
  medium: 'Worth fixing',
  low: 'Minor',
}

const MODE: Record<NonNullable<Explained['mode']>, string> = {
  full: 'a full review',
  light: 'a light review, with fewer checks than a full one',
  'follow-up': 'a follow-up review of the changes since the last review',
}

const quote = (text: string) =>
  maskSecrets(text)
    .trim()
    .split('\n')
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n')

function where(finding: ExplainFinding): string {
  if (finding.path === null) return 'not tied to one line'
  if (finding.line === null) return `\`${finding.path}\``
  const range = finding.startLine === null ? '' : `${finding.startLine}-`
  return `\`${finding.path}:${range}${finding.line}\``
}

function finding(entry: ExplainFinding, index: number): string {
  const lines = [
    `### ${index + 1}. ${entry.preExisting ? 'Pre-existing, non-blocking' : WEIGHT[entry.severity]}: ${entry.title}`,
    `Where: ${where(entry)}`,
    entry.body.trim() === ''
      ? 'The reviewer gave no further explanation.'
      : `Why it matters, and what would fix it:\n\n${quote(entry.body)}`,
  ]
  if (entry.fixedIn !== null) {
    lines.push(`A later pull request in the stack, #${entry.fixedIn}, already fixes this.`)
  }
  if (entry.checked !== null && entry.checked.effect !== 'none') {
    const verdict =
      entry.checked.effect === 'supports'
        ? 'The data agrees with this finding.'
        : 'The data contradicts this finding, so treat it with care.'
    lines.push(
      `Checked against real data: ${verdict}${entry.checked.note === '' ? '' : ` ${entry.checked.note}`}`,
    )
  }
  return lines.join('\n\n')
}

const ASKED: Record<NonNullable<ExplainQuestion['askOf']>, string> = {
  author: 'the author',
  product: 'whoever owns the product decision',
}

function question(entry: ExplainQuestion): string {
  const who = entry.askOf === null ? '' : `For ${ASKED[entry.askOf]}: `
  const why = entry.why === null || entry.why === '' ? '' : `\n  Why it matters: ${entry.why}`
  return `- ${who}${entry.text}${why}`
}

function flag(entry: ExplainFlag): string {
  const where = entry.where === null ? '' : ` (${entry.where})`
  return `- \`${entry.kind}\`${where}, ${entry.action}: ${entry.concern}`
}

const RULES =
  'The verdict follows three rules in order: a blocking problem means Request Changes; otherwise an open question for the author means Comment; otherwise Approve.'

/** Why the verdict is what it is, in plain words, from the most severe finding or the questions. */
function reason(run: Explained): string {
  const questions = run.questions.some((item) => item.askOf !== 'product')
  if (run.verdict === 'Comment' && !questions)
    return 'The saved review recorded Comment without an open author question. Under the current policy, only a blocker would prevent approval.'
  const blocking = run.findings.find((entry) => entry.severity === 'blocking' && !entry.preExisting)
  const why =
    blocking !== undefined
      ? `${WEIGHT.blocking}: ${blocking.title}. A blocking problem means Request Changes.`
      : questions
        ? 'No blocking problem was found. The author has an open question to answer. That means Comment.'
        : 'No blocking problem was found, and no question is open for the author. That means Approve.'
  return `${why}\n\n${RULES}`
}

function checked(run: Explained): string[] {
  const lines: string[] = []
  if (run.reviewedAreas.length > 0) lines.push(`Reviewed for: ${run.reviewedAreas.join(', ')}.`)
  if (run.cutOffAreas.length > 0)
    lines.push(`Cut off and not re-read: ${run.cutOffAreas.join(', ')}.`)
  for (const area of run.notReviewed) lines.push(`Not reviewed, ${area.area}: ${area.reason}`)
  for (const source of run.blockedSources) {
    lines.push(
      `Could not check against ${source.name}${source.reason === '' ? '' : `: ${source.reason}`}`,
    )
  }
  if (run.evidenceError !== null)
    lines.push(`The check against real data failed: ${run.evidenceError}`)
  else if (run.checkedSources > 0) {
    lines.push(`Findings were checked against ${run.checkedSources} source(s) of real data.`)
  }
  if (run.olderSkipped) {
    lines.push('Older resolved or hidden review history was not read.')
  }
  if (run.stack !== null) {
    lines.push(
      `This is pull request ${run.stack.position} of ${run.stack.total} in a stack, reviewed in the context of the others.${run.stack.staleBase ? ` Its base branch \`${run.stack.rootBase}\` is not the default branch and no open pull request has it as head, so the base may be stale.` : ''}`,
    )
  }
  return lines.length === 0 ? ['No record of what was checked.'] : lines.map((line) => `- ${line}`)
}

/** A Markdown explainer for a reader who has not read the code, built only from the run's files. */
export function renderExplained(run: Explained): string {
  return maskSecrets(renderMarkdown(run))
}

function renderMarkdown(run: Explained): string {
  const name = run.repo === null || run.pr === null ? 'Pull request' : `${run.repo}#${run.pr}`
  const sorted = ORDER.flatMap((severity) =>
    run.findings.filter((entry) => entry.severity === severity),
  )
  const head = [
    `# ${name}${run.title === null ? '' : `: ${run.title}`}`,
    [
      ...(run.url === null ? [] : [run.url]),
      ...(run.head === null ? [] : [`head ${run.head.slice(0, 7)}`]),
      ...(run.mode === null ? [] : [`This was ${MODE[run.mode]}.`]),
    ].join(' · '),
  ].filter((line) => line !== '')
  if (run.skipReason !== null) {
    return `${[...head, '## Verdict', `Nothing was reviewed: ${run.skipReason}`].join('\n\n')}\n`
  }
  const sections = [
    ...head,
    '## What this pull request does',
    run.pullRequestSummary === ''
      ? 'No description of the change was recorded.'
      : run.pullRequestSummary,
    `## Verdict: ${run.verdict ?? 'not recorded'}`,
    reason(run),
    ...posted(run),
    ...(run.summary === '' ? [] : [run.summary]),
    `## Findings (${sorted.length})`,
    sorted.length === 0 ? 'None.' : sorted.map(finding).join('\n\n'),
    '## Open questions',
    run.questions.length === 0 ? 'None.' : run.questions.map(question).join('\n'),
    ...(run.flags.length === 0
      ? []
      : [
          '## Flags',
          'A flag is a concern only a person can settle. A `hold` flag makes `run --post auto` hold the review; a `notify` flag lets it post and tells a person.',
          run.flags.map(flag).join('\n'),
        ]),
    ...(run.friction.length === 0
      ? []
      : [
          '## Reviewer friction',
          'What the reviewer itself met while making this review. It is for whoever improves the reviewer; it was not posted and changed nothing above.',
          run.friction
            .map((entry) => `- \`${entry.kind}\` (${entry.step}): ${entry.what}`)
            .join('\n'),
        ]),
    ...(run.notes.length === 0
      ? []
      : ['## Notes', run.notes.map((note) => `- ${note}`).join('\n')]),
    ...(run.dependencies.length === 0
      ? []
      : [
          '## Depends on',
          run.dependencies
            .map((entry) => `- ${entry.on} (${entry.state}): ${entry.why}`)
            .join('\n'),
        ]),
    '## What was checked, and what was not',
    checked(run).join('\n'),
    '## Cost',
    run.costUsd === null ? 'Not recorded.' : `$${run.costUsd.toFixed(2)} to produce this review.`,
  ]
  return `${sections.join('\n\n')}\n`
}
