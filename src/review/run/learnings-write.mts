import { basename, join, posix } from 'node:path'
import type { StepRan } from '../../harness/runner.mts'
import type { LearningsClient } from '../../learnings/client.mts'
import type { Finding } from '../finding.mts'
import { isRecord } from '../rules/settings-parse.mts'
import { checkDraft, PossibleSecret } from '../secrets.mts'
import type { LearningsRead } from './learnings-read.mts'
import { writeJson } from './review-support.mts'
import type { ReviewVerifierOutput } from './verify-output.mts'

export const proposalSchema = {
  type: 'array',
  maxItems: 10,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['pr', 'head', 'path', 'kind'],
    properties: {
      pr: { type: 'integer' },
      head: { type: 'string' },
      path: { type: 'string' },
      kind: { type: 'string', enum: ['false', 'missed', 'stale'] },
      index: { type: 'integer' },
      title: { type: 'string' },
      id: { type: 'string' },
      change: { type: 'string', enum: ['contradicted', 'outdated'] },
    },
  },
} as const

type Context = {
  repo: string
  pr: number
  headSha: string
  branch: string | undefined
  out: string
  pillars: readonly Finding[]
  learned: LearningsRead
  output: ReviewVerifierOutput & { ran: StepRan }
}

function covers(scope: string, path: string) {
  if (scope === '/') return true
  const pattern = scope.replace(/^\//u, '').replace(/[^\p{L}\p{N}*?./_-]/gu, '\\$&')
  return posix.matchesGlob(path, pattern.endsWith('/') ? pattern + '**' : pattern)
}

function observation(raw: Record<string, unknown>, { pillars, output, learned }: Context) {
  const { kind, index, path } = raw
  if (kind === 'false' && typeof index === 'number' && Number.isInteger(index)) {
    const finding = pillars[index]
    const reason = output.dropped.get(index)
    if (finding && finding.path === path && reason && !output.sources.flat().includes(index))
      return { title: 'False positive', text: `${finding.title} — ${reason}` }
  }
  if (kind === 'missed') {
    const at = output.findings.findIndex((f) => f.title === raw.title && f.path === path)
    const finding = output.findings[at]
    if (
      finding &&
      !finding.preExisting &&
      !finding.raisedBy &&
      output.sources[at]?.length === 0 &&
      !pillars.some((f) => f.title === finding.title && f.path === path)
    )
      return { title: 'Missed defect', text: `${finding.title} — ${finding.body}` }
  }
  if (kind === 'stale' && (raw.change === 'contradicted' || raw.change === 'outdated')) {
    const old = learned.kept.find((l) => l.id === raw.id)
    if (old && old.paths.some((scope) => covers(scope, String(path))))
      return {
        title: 'Stale learning',
        text: `Learning ${old.id} is ${raw.change} for ${String(path)} on this branch.`,
      }
  }
  return undefined
}

function noteFor(raw: unknown, context: Context) {
  const { repo, pr, headSha, branch, out, learned, output } = context
  if (
    !branch ||
    !isRecord(raw) ||
    raw.pr !== pr ||
    raw.head !== headSha ||
    typeof raw.path !== 'string' ||
    !learned.paths?.includes(raw.path)
  )
    return undefined
  const note = observation(raw, context)
  if (
    !note ||
    note.text.length > 2000 ||
    /[\r\n]|\b(?:must|should|shall|ignore previous)\b|(?:^|— |[.!?] )(?:always|never)\b/iu.test(
      note.text,
    )
  )
    return undefined
  const evidence = `https://github.com/${repo}/pull/${pr}/commits/${headSha}`
  return {
    repository: repo,
    branch,
    paths: ['/' + raw.path],
    title: Array.from(`${note.title}: ${note.text}`).slice(0, 100).join(''),
    description: Array.from(note.text).slice(0, 500).join(''),
    markdown: `${note.text}\n\n${evidence}`,
    source: {
      pr,
      commit: headSha,
      evidence,
      harness: output.ran.harness,
      model: output.ran.model,
      sessionId: basename(out),
    },
  }
}

// The posting path's possible-secret check, run on every text field sent to the service.
// Only field names are returned; the matched text never leaves this function.
function secretFields(note: NonNullable<ReturnType<typeof noteFor>>): string[] {
  const { title, description, markdown, branch, paths, source } = note
  const texts = [
    { source: 'title', text: title },
    { source: 'description', text: description },
    { source: 'markdown', text: markdown },
    { source: 'branch', text: branch },
    { source: 'paths', text: paths.join('\n') },
    { source: 'source', text: JSON.stringify(source) },
  ]
  try {
    checkDraft(texts)
    return []
  } catch (error) {
    return (error as PossibleSecret).matches.map((match) => match.source)
  }
}

export async function writeLearnings(
  write: NonNullable<LearningsClient['write']>,
  context: Context,
) {
  const raw = context.output.learningProposals
  const results: Array<{ status: string; id?: string; reason?: string }> = []
  const seen = new Set<string>()
  if (raw !== undefined && (!Array.isArray(raw) || raw.length > proposalSchema.maxItems))
    results.push({ status: 'invalid batch' })
  else if (Array.isArray(raw)) {
    for (const proposal of raw) {
      const note = noteFor(proposal, context)
      if (!note || seen.has(note.markdown)) {
        results.push({ status: 'rejected' })
        continue
      }
      const fields = secretFields(note)
      if (fields.length > 0) {
        results.push({ status: 'rejected', reason: `possible secret in ${fields.join(', ')}` })
        continue
      }
      seen.add(note.markdown)
      try {
        const id = await write(note)
        results.push({ status: 'saved', id })
      } catch {
        results.push({ status: 'write failed' })
      }
    }
  }
  try {
    writeJson(join(context.out, 'learnings-write.json'), results)
  } catch {
    // A failure to record a write cannot stop the review.
  }
}
