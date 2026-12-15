import type { StepRan } from '../../harness/runner.mts'
import { join } from 'node:path'

import { diffExcerpt, splitDiff } from '../diff-files.mts'
import { throwIfStopped } from '../step-watch.mts'
import { pluginRoot } from '../../plugin-root.mts'
import { addUsage } from '../benchmark/usage.mts'
import type { PrepareSummary } from '../prepare-summary.mts'
import type { PluginInstall } from '../plugins.mts'
import { loadPluginTargets } from './plugin-targets.mts'
import { ReviewError } from '../finding.mts'
import type { StepModels } from '../models.mts'
import type { ReviewPlan } from '../plan.mts'
import { keepFallback, saveFailedSteps } from './failed-steps.mts'
import { enabledReviewTargets } from './review-focus.mts'
import { read, writeJson, type ReviewSteps } from './review-support.mts'
import { selectSkills, type RuleSkill } from './select-skills.mts'

type SelectionSteps = Pick<ReviewSteps, 'exec' | 'references' | 'rulePlugins' | 'targets'>

type SelectionRun = {
  models: StepModels
  out: string
  tree: string
  title: string
  skills: RuleSkill[]
  settings: object
  installs: PluginInstall[]
}

/** A SQL escalation changes the scope. Select again on the full diff with targets enabled. */
export async function chooseSkills(
  steps: SelectionSteps,
  run: SelectionRun,
  initial: PrepareSummary,
) {
  const first = await selectForPlan(steps, run, initial.plan, initial.sqlReview)
  if (initial.sqlReview === undefined || first.skillChoice.sqlEffort === 'keep')
    return { ...first, prepared: initial }
  // Only the initial selection can owe a SQL decision. Target selection cannot change it.
  const sqlEffort = first.skillChoice.sqlEffort ?? 'unknown'
  const plan = initial.sqlReview.highEffort(sqlEffort)
  writeJson(join(run.out, 'plan.json'), plan)
  const { skillChoice, declared } = await selectForPlan(
    steps,
    run,
    plan,
    undefined,
    first.skillChoice.ran,
  )
  skillChoice.sqlEffort = sqlEffort
  skillChoice.usage = addUsage(first.skillChoice.usage, skillChoice.usage)
  writeJson(join(run.out, 'skills.json'), skillChoice)
  return { prepared: { ...initial, plan, mode: plan.mode }, skillChoice, declared }
}

async function selectForPlan(
  steps: SelectionSteps,
  run: SelectionRun,
  plan: ReviewPlan,
  sqlReview: PrepareSummary['sqlReview'],
  previous?: StepRan,
) {
  const declared =
    plan.mode === 'full' && steps.targets?.disabled !== 'all'
      ? loadPluginTargets(run.installs, steps.rulePlugins)
      : undefined
  const source = plan.sinceSha !== null ? 'since' : 'diff'
  const offers =
    plan.mode === 'full'
      ? enabledReviewTargets(steps.references, steps.targets, declared?.targets).map(
          ({ name, when }) => ({
            name,
            when,
          }),
        )
      : []
  const patch = join(run.out, `${source}.patch`)
  const choice = await selectSkills({
    title: run.title,
    ...(sqlReview !== undefined
      ? {
          sql: {
            generatedPaths: sqlReview.generatedPaths,
            rules: join(pluginRoot(), 'ast-rules', 'sql', 'sgconfig.yml'),
            patch,
          },
        }
      : {}),
    index: read(join(run.out, source, 'INDEX.md')),
    excerpt: diffExcerpt(splitDiff(read(patch))),
    skills: run.skills,
    ...(offers.length === 0 ? {} : { targets: offers }),
    rulePlugins: steps.rulePlugins,
    settings: run.settings,
    models: run.models,
    exec: steps.exec,
    cwd: run.tree,
  })
  throwIfStopped(run.models.watch)
  const ran = keepFallback(previous, choice.ran)
  if (ran) choice.ran = ran
  const ignored = declared?.ignored ?? []
  if (ignored.length > 0) choice.ignoredTargets = [...ignored]
  writeJson(join(run.out, 'skills.json'), choice)
  if (choice.error !== undefined) {
    if (steps.rulePlugins.length === 0) return { skillChoice: { ...choice, targets: [] }, declared }
    saveFailedSteps(run.out, [{ step: 'selection', ran: choice.ran }])
    throw new ReviewError(`Skill selection failed, so no review was run: ${choice.error}`)
  }
  return { skillChoice: choice, declared }
}
