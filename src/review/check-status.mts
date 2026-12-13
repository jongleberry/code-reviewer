import { checkSecrets } from './secrets.mts'
import { readCheck } from './check-read.mts'
import type { CheckRunConclusion, CheckRunResult, Report } from './check-run.mts'

type CommitState = 'pending' | 'success' | 'failure' | 'error'

const COMMIT_STATES: Record<CheckRunConclusion, CommitState> = {
  success: 'success',
  neutral: 'success',
  skipped: 'success',
  failure: 'failure',
  cancelled: 'error',
  action_required: 'pending',
}

/** GitHub rejects a commit status description over 140 characters. */
const DESCRIPTION_CHARS = 140

/** Without an App there are no check runs, so the same state goes out as a commit status. */
export async function writeCommitStatus(input: Report, context: string): Promise<CheckRunResult> {
  const { step } = input
  const sha = await input.headSha()
  if (step.onlyIfOpen === true) {
    // An abort with no review of its own running leaves a finished status standing; an unreadable
    // one is an error, as the status could be a verdict.
    const found = await readCheck({ ...input, name: context, headSha: sha })
    if (found.kind === 'unreadable') throw new Error(found.reason)
    if (found.kind === 'completed') return { status: 'completed', url: null, via: 'commit-status' }
  }
  const description = step.title.slice(0, DESCRIPTION_CHARS)
  checkSecrets(description)
  await input.run([
    'api',
    '--method',
    'POST',
    `repos/${input.repo}/statuses/${sha}`,
    '-f',
    `state=${step.conclusion === undefined ? 'pending' : COMMIT_STATES[step.conclusion]}`,
    '-f',
    `context=${context}`,
    '-f',
    `description=${description}`,
    ...(step.url === undefined ? [] : ['-f', `target_url=${step.url}`]),
    '--silent',
  ])
  return {
    status: step.conclusion === undefined ? 'in_progress' : 'completed',
    url: step.url ?? null,
    via: 'commit-status',
  }
}
