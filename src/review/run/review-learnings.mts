import { join } from 'node:path'

import type { StepModels } from '../models.mts'
import { learningsReport, readLearnings, type LearningsRead } from './learnings-read.mts'
import { read, writeJson, type ReviewSteps } from './review-support.mts'

/** The changed paths of `base...head`, from the checkout. */
async function changedPaths(
  steps: ReviewSteps,
  tree: string,
  baseSha: string,
  headSha: string,
): Promise<string[]> {
  const listed = await steps.exec(
    'git',
    ['diff', '--no-ext-diff', '--name-only', '-z', `${baseSha}...${headSha}`],
    { cwd: tree },
  )
  return listed.split('\0').filter((path) => path !== '')
}

/**
 * Starts the learnings read beside the pillars, when the machine configures a learnings service,
 * and saves what it found as `learnings.json`. It never rejects: a failure is recorded there and
 * the review goes on without learnings.
 */
export async function startLearnings(
  steps: ReviewSteps,
  input: {
    out: string
    repo: string
    title: string
    tree: string
    baseSha: string
    headSha: string
    settings: object
    models: StepModels
  },
): Promise<LearningsRead | undefined> {
  const client = steps.learnings
  if (client === undefined) return undefined
  const found = await (async (): Promise<LearningsRead> => {
    try {
      const paths = await changedPaths(steps, input.tree, input.baseSha, input.headSha)
      const result = await readLearnings({
        client,
        repository: input.repo,
        instructions: read(join(steps.references, 'learnings.md')),
        title: input.title,
        paths,
        models: input.models,
        settings: input.settings,
        exec: steps.exec,
        cwd: input.tree,
      })
      return client.write ? { ...result, paths } : result
    } catch (error) {
      return { offered: 0, kept: [], error: (error as Error).message, usage: null }
    }
  })()
  try {
    writeJson(join(input.out, 'learnings.json'), learningsReport(found))
  } catch {
    // The report carries the same record; a run directory that cannot be written fails later.
  }
  return found
}
