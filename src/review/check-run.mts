import { checkDraft, maskSecrets } from './secrets.mts'
import type { GhAuth, RunTextCommand } from '../gh-cli/index.mts'
import type { Verdict } from './render.mts'
import { findCheckRun, type FoundCheckRun } from './check-run-find.mts'
import { writeCommitStatus } from './check-status.mts'
import type { ReviewSettings } from './settings.mts'
import type { TrustedAuthors } from './trust.mts'

export type CheckRunConclusion =
  | 'success'
  | 'failure'
  | 'neutral'
  | 'cancelled'
  | 'skipped'
  | 'action_required'

/** `conclusion` absent starts the check run; present completes it. */
export type CheckRunStep = {
  conclusion?: CheckRunConclusion
  title: string
  summary: string
  /** Where the check links: the first posted review, or the pull request for a held one. */
  url?: string
  /** Completes only a run still open: a finished verdict at this head is not undone by it. */
  onlyIfOpen?: boolean
}

/** `via` names what was written: a check run under App auth, a commit status otherwise. */
export type CheckRunResult =
  | {
      status: 'in_progress' | 'completed'
      url: string | null
      via: 'check-run' | 'commit-status'
    }
  | { status: 'failed'; error: string }

const CONCLUSIONS: Record<Verdict, CheckRunConclusion> = {
  Approve: 'success',
  'Request Changes': 'failure',
  Comment: 'neutral',
}

export const STARTED: CheckRunStep = {
  title: 'Code review in progress',
  summary: 'A review of this head is running.',
}

export function postedStep(verdict: Verdict, urls: readonly string[]): CheckRunStep {
  const summary = urls.join('\n')
  // A review has already landed. Retrying a flagged link would leave its check pending forever.
  if (maskSecrets(summary) !== summary) {
    return {
      conclusion: CONCLUSIONS[verdict],
      title: verdict,
      summary: 'Review posted. See the pull request.',
    }
  }
  return {
    conclusion: CONCLUSIONS[verdict],
    title: verdict,
    summary,
    ...(urls[0] === undefined ? {} : { url: urls[0] }),
  }
}

export function abortedStep(reason?: string): CheckRunStep {
  return {
    conclusion: 'cancelled',
    title: 'Code review cancelled',
    summary: reason ?? 'The review was dropped without a verdict.',
    onlyIfOpen: true,
  }
}

/**
 * A finished review waiting for a person is not a pass, so it completes as `action_required` and
 * links the pull request, where the person acts (GitHub needs a details URL for this conclusion).
 */
export function heldStep(reason: string, url: string): CheckRunStep {
  return {
    conclusion: 'action_required',
    title: `Held for a person: ${reason}`,
    summary: reason,
    url,
  }
}

export function skippedStep(reason: string, url?: string): CheckRunStep {
  return {
    conclusion: 'skipped',
    title: 'Code review skipped',
    summary: reason,
    ...(url === undefined ? {} : { url }),
  }
}

export type Report = {
  settings: ReviewSettings
  mode: GhAuth['mode']
  run: RunTextCommand
  repo: string
  headSha: () => Promise<string>
  step: CheckRunStep
  /** The App's `<slug>[bot]` login, to find its own check run among others of the same name. */
  appLogin?: () => Promise<string | undefined>
  /** The logins whose statuses count under the `gh` login, to tell an open status from a finished one. */
  trusted: () => Promise<TrustedAuthors>
}

function stepFields(step: CheckRunStep): string[] {
  return [
    '-f',
    `status=${step.conclusion === undefined ? 'in_progress' : 'completed'}`,
    ...(step.conclusion === undefined ? [] : ['-f', `conclusion=${step.conclusion}`]),
    ...(step.url === undefined ? [] : ['-f', `details_url=${step.url}`]),
    '-f',
    `output[title]=${step.title}`,
    '-f',
    `output[summary]=${step.summary}`,
  ]
}

function sameState(found: FoundCheckRun, step: CheckRunStep): boolean {
  return (
    found.status === 'completed' &&
    found.conclusion === step.conclusion &&
    found.title === step.title &&
    found.summary === step.summary &&
    (step.url === undefined || found.detailsUrl === step.url)
  )
}

async function writeCheckRun(input: Report, name: string): Promise<CheckRunResult> {
  const { step } = input
  checkDraft([
    { source: 'check title', text: step.title },
    { source: 'check summary', text: step.summary },
  ])
  const completed = step.conclusion !== undefined
  const sha = await input.headSha()
  // Only the start step creates a run; a later step completes that run when it can be found.
  const found = completed ? await findCheckRun(input, name, sha) : undefined
  // The same state again (a repeated post or abort) changes nothing, so it is not written again.
  if (found !== undefined && sameState(found, step)) {
    return { status: 'completed', url: found.url, via: 'check-run' }
  }
  // An abort with no review of its own running leaves the head's finished verdict standing.
  if (found !== undefined && found.status === 'completed' && step.onlyIfOpen === true) {
    return { status: 'completed', url: found.url, via: 'check-run' }
  }
  const id = found?.id
  const out = await input.run([
    'api',
    '--method',
    id === undefined ? 'POST' : 'PATCH',
    id === undefined ? `repos/${input.repo}/check-runs` : `repos/${input.repo}/check-runs/${id}`,
    ...(id === undefined ? ['-f', `name=${name}`, '-f', `head_sha=${sha}`] : []),
    ...stepFields(step),
    '-q',
    '.html_url',
  ])
  return { status: completed ? 'completed' : 'in_progress', url: out.trim(), via: 'check-run' }
}

/**
 * Writes the check run for `step`: the start step creates it, later steps complete the run found
 * by name and head (a new one only when none exists); without App auth it writes a commit status
 * with the same name as its context. A failure is returned, not thrown, so a posted review is
 * never lost to a check-run error; the caller must pass it on to a person.
 */
export async function reportCheckRun(input: Report): Promise<CheckRunResult> {
  const { settings } = input
  try {
    return input.mode === 'app'
      ? await writeCheckRun(input, settings.checkRun.name)
      : await writeCommitStatus(input, settings.checkRun.name)
  } catch (error) {
    return { status: 'failed', error: error instanceof Error ? error.message : String(error) }
  }
}
