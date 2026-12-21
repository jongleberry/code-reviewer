import { renderIncompleteRules } from './report-friction.mts'
import { totalLabel } from './report-usage.mts'
import type { Usage } from '../benchmark/usage.mts'
import { renderModelTable } from '../benchmark/usage-summary.mts'
import { renderAnswer, type Answer } from '../answers.mts'
import type { Finding } from '../finding.mts'
import { renderQuestions } from '../question.mts'
import { raisedByLine } from '../raised-by.mts'
import { locationText } from '../render.mts'
import { dependencyLine } from '../dependency-render.mts'
import { renderCarried } from './carried-report.mts'
import { renderRegression } from './regression-report.mts'
import { renderPush } from './push-report.mts'
import { renderReplies } from '../replies/report.mts'
import { renderRan } from './report-models.mts'
import { renderStack } from './stack-report.mts'
import { renderPasses } from './completion-render.mts'
import { renderFollowUps } from './follow-up-render.mts'
import { renderEvidence } from './evidence-render.mts'
import { renderFocusReport } from './focus-report.mts'
import { costBreakdown } from './report-cost.mts'
import type { ReportData } from './report.mts'
import { renderPillarSkills, type ReportFinding, type ReportPillar } from './report-pillars.mts'

function money(value: number | null): string {
  return value === null ? 'unknown' : `$${value.toFixed(4)}`
}

function quote(text: string): string {
  return `> ${text.trim().replaceAll('\n', '\n> ')}`
}

function where(finding: Finding): string {
  const location = locationText(finding)
  return location === '' ? '' : ` (${location})`
}

function verified(finding: Finding, index: number, fixedIn?: number): string {
  const later = fixedIn === undefined ? '' : ` (fixed in a later member, #${fixedIn})`
  const head = `${index + 1}. **[${finding.severity}]** ${finding.title}${where(finding)} (${finding.pillar})${later}`
  const prevent = finding.prevent === undefined ? '' : `\n\n**Prevent:** ${finding.prevent}`
  const fix = finding.fix === undefined ? '' : `\n\n**For the fix:**\n\n${quote(finding.fix)}`
  return `${head}\n\n${quote(finding.body)}${fix}${prevent}${raisedByLine(finding.raisedBy)}`
}

function raw(finding: ReportFinding): string {
  const status = finding.dropped
    ? ` — dropped${finding.droppedReason === undefined ? '' : `: ${finding.droppedReason}`}`
    : ' — kept'
  return `- **[${finding.severity}]** ${finding.title}${where(finding)}${status}\n\n${quote(finding.body)}`
}

function renderPostWarnings(warnings: readonly string[]): string[] {
  if (warnings.length === 0) return []
  return [`### Posted text\n\n${warnings.map((warning) => `- ${warning}`).join('\n')}`]
}

function usageLine(usage: Usage | null): string {
  if (usage === null) return 'no usage recorded'
  const turns = usage.turns === null ? 'n/a' : String(usage.turns)
  const amount = money(usage.costUsd)
  return `${usage.partialCost ? `unknown (${amount} known)` : amount}, ${turns} turns`
}

function pillar(result: ReportPillar, selected: readonly string[]): string {
  const lines = [
    `#### ${result.pillar} (${result.model})`,
    ...renderPillarSkills(result, selected),
    `Cost: ${usageLine(result.usage)}${result.failedAttempts.length === 0 ? '' : `, plus ${result.failedAttempts.length} failed attempt(s)`}`,
  ]
  if (result.error !== undefined) lines.push(`Failed: ${result.error}`)
  else if (result.findings.length === 0) lines.push('No findings.')
  else lines.push(`Findings (${result.findings.length}):`, ...result.findings.map(raw))
  return lines.join('\n\n')
}

function renderAnswers(answers: readonly Answer[], warnings: readonly string[]): string[] {
  if (answers.length === 0 && warnings.length === 0) return []
  return [
    `### Answers to other reviewers (${answers.length})`,
    ...answers.map((answer) => `- thread \`${answer.thread}\`\n\n${quote(renderAnswer(answer))}`),
    ...warnings.map((warning) => `- Not posted: ${warning}`),
  ]
}

/** One line on the learnings read: what was kept of what was offered, and why a read failed. */
function renderLearnings(learnings: ReportData['learnings']): string[] {
  if (learnings === undefined) return []
  const kept = learnings.kept.map((entry) => `${entry.title} (${entry.why || 'no reason given'})`)
  const error = learnings.error === undefined ? '' : ` Read error: ${learnings.error}.`
  return [
    `Learnings: ${learnings.kept.length} of ${learnings.offered} kept${kept.length === 0 ? '' : `: ${kept.join('; ')}`}.${error}`,
  ]
}

function tokenTable(data: ReportData, unattributedReplies: number): string[] {
  const table = renderModelTable(data.usageByModel, 'Step')
  const remainder = money(unattributedReplies)
  return [
    '### Tokens by model',
    'Input counts fresh, cache read and cache creation tokens. Failed attempts are included.',
    remainder === '$0.0000'
      ? table
      : `${table}\n| replies (unattributed) | — | — | — | — | ${remainder} |`,
  ]
}

export function renderReport(data: ReportData): string {
  const cost = costBreakdown(data)
  const total = totalLabel(data, money(cost.total))
  const sections = [
    `## ${data.repo}#${data.pr}: ${data.title}`,
    `[${data.url}](${data.url}) · head \`${data.headSha.slice(0, 7)}\``,
    `**Mode:** ${data.mode} · **Effort:** ${data.effort}`,
    ...(data.reasons.length === 0 ? [] : [data.reasons.map((reason) => `- ${reason}`).join('\n')]),
    ...(data.stack === undefined ? [] : renderStack(data.stack)),
    ...(data.push === undefined ? [] : renderPush(data.push)),
    ...(data.carried === undefined ? [] : renderCarried(data.carried)),
    ...(data.dependencies === undefined
      ? []
      : ['### Dependencies', data.dependencies.map(dependencyLine).join('\n')]),
  ]
  if (data.skipReason !== undefined) {
    sections.push(
      `**Skipped:** ${data.skipReason}`,
      ...renderRan(data.ran ?? []),
      `Total cost: ${total}`,
      ...(cost.failedReplies > 0 ? tokenTable(data, cost.unattributedReplies) : []),
    )
    return `${sections.join('\n\n')}\n`
  }
  sections.push(
    '### What the pull request does',
    data.pullRequestSummary === ''
      ? '_The verifier returned no summary._'
      : data.pullRequestSummary,
    `### Verdict: ${data.verdict ?? 'none'}`,
    data.summary,
    ...renderIncompleteRules(data.unreadableInstructions),
    `### Verified findings (${data.findings.length})`,
    data.findings.length === 0
      ? 'None.'
      : data.findings
          .map((finding, at) =>
            verified(finding, at, data.stack?.fixedLater.find((entry) => entry.finding === at)?.pr),
          )
          .join('\n\n'),
    ...renderRegression(data.regression),
    ...(data.splitProposal === undefined ? [] : [`### Proposed split\n\n${data.splitProposal}`]),
    ...(data.impact === undefined
      ? []
      : [`### Impact: ${data.impact.kind}\n\n${data.impact.basis ?? ''}`.trimEnd()]),
    ...renderAnswers(data.answers ?? [], data.answerWarnings ?? []),
    ...renderQuestions(data.questions ?? []),
    ...renderFocusReport(data.focus, data.droppedTargets),
    ...renderPasses(data),
    ...renderFollowUps(data.followUps),
    ...renderPostWarnings(data.postWarnings ?? []),
    ...(data.fixedThreadIds.length === 0
      ? []
      : [
          '### Fixed since the last review',
          `After posting, run \`code-reviewer resolve --repo ${data.repo} --pr ${data.pr} --thread ${data.fixedThreadIds.join(' ')}\`.`,
        ]),
    ...(data.evidence === undefined
      ? []
      : renderEvidence(data.evidence, data.findings, money(cost.evidence))),
    '### Pillars',
    `Skills selected: ${data.skillSelection.selected.length === 0 ? 'none' : data.skillSelection.selected.join(', ')}${data.skillSelection.error === undefined ? '' : ` (selection error: ${data.skillSelection.error})`}`,
    ...(data.skillSelection.targets === undefined || data.skillSelection.targets.length === 0
      ? []
      : [`Targets selected: ${data.skillSelection.targets.join(', ')}`]),
    ...(data.skillSelection.ignoredTargets === undefined
      ? []
      : data.skillSelection.ignoredTargets.map((line) => `Targeted check declaration: ${line}`)),
    ...(data.contextNote === undefined
      ? []
      : [`Context file: not built (${data.contextNote}); the pillars ran without it.`]),
    ...(data.earlierReviewNote === undefined
      ? []
      : [`Earlier review: not given to the verifier (${data.earlierReviewNote}).`]),
    ...(data.earlierEvidence === undefined
      ? []
      : [
          `Earlier evidence offered to the verifier as still holding: ${data.earlierEvidence.map((item) => `${item.source} (${item.status} at ${item.commit.slice(0, 12)})`).join(', ')}.`,
        ]),
    ...renderLearnings(data.learnings),
    ...data.pillars.map((result) => pillar(result, data.skillSelection.selected)),
    '### Skipped pillars',
    data.skipped.length === 0
      ? 'None.'
      : data.skipped.map((entry) => `- ${entry.pillar}: ${entry.reason}`).join('\n'),
    ...renderRan(data.ran ?? []),
    ...renderReplies(data.replies),
    '### Cost',
    `Total: ${total} (skill selection ${money(cost.selection)}, pillars ${money(cost.pillars)}, verifier ${money(cost.verifier)}${data.verifier === null ? '' : `, ${data.verifier.model}`}${data.evidence === undefined ? '' : `, evidence ${money(cost.evidence)}`}${data.followUps === undefined || data.followUps.rounds === 0 ? '' : `, follow-ups ${money(cost.followUps)}`}${data.learnings === undefined ? '' : `, learnings ${money(cost.learnings)}`}${cost.failedReplies > 0 ? `, failed replies ${money(cost.failedReplies)}` : ''})`,
    ...tokenTable(data, cost.unattributedReplies),
  )
  return `${sections.join('\n\n')}\n`
}
