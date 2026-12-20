import type { SkillChoice } from '../run/types.mts'
import type { SelectionCaseScore } from './selection-score.mts'
import type { TargetCaseScore } from './selection-targets.mts'
import type { Measured, StepRow } from './results-write.mts'

/** A saved selection attempt: the choice and the model it was made on. */
export type SavedChoice = SkillChoice & {
  model?: string
  /** The target names the attempt was offered; absent in an attempt saved before they were kept. */
  offeredTargets?: string[]
  /** The `--rules-dir` the attempt's rule skills came from; absent for a normal run. */
  rulesDir?: string
}

/**
 * The model the case's answered attempts record: that model, undefined when none recorded one, and
 * a joined name when they differ, so a case re-run on another model is never taken for either.
 */
function modelOf(choices: ReadonlyArray<SavedChoice | undefined>): string | undefined {
  const models = new Set(
    choices.flatMap((choice) =>
      choice === undefined || choice.error !== undefined ? [] : [choice.model],
    ),
  )
  const [only] = models
  if (models.size <= 1) return only
  return [...models]
    .map((model) => model ?? 'unrecorded')
    .toSorted()
    .join(' and ')
}

/**
 * One case's counts per attempt that answered: expected skills all selected (`selection`), no
 * unwanted skill selected (`selection-unwanted`, for a case that declares `unwantedSkills`), and
 * every expected target selected and no unwanted one (`selection-targets`). A case with no
 * answered attempt has none.
 */
export function selectionMeasured(
  choices: ReadonlyArray<SavedChoice | undefined>,
  skills: SelectionCaseScore | undefined,
  targets: TargetCaseScore | undefined,
): StepRow[] {
  const model = modelOf(choices)
  const row = (caseId: string, attempts: number, passed: number): Measured => ({
    caseId,
    model,
    arm: 'with-skills',
    // An override run's attempts are an experiment, so `--record` skips them.
    flags: { 'rules-dir': choices.find((choice) => choice?.rulesDir !== undefined)?.rulesDir },
    counts: { attempts, passed, total: attempts },
  })
  const rows: StepRow[] = []
  if (skills !== undefined && skills.attempts.length > 0) {
    const { id, attempts } = skills
    rows.push({
      step: 'selection',
      row: row(id, attempts.length, attempts.filter((attempt) => attempt.hit).length),
    })
    if (skills.unwanted !== undefined)
      rows.push({
        step: 'selection-unwanted',
        row: row(
          id,
          attempts.length,
          attempts.filter((attempt) => !attempt.unwanted?.length).length,
        ),
      })
  }
  if (targets !== undefined && targets.attempts.length > 0)
    rows.push({
      step: 'selection-targets',
      row: row(
        targets.id,
        targets.attempts.length,
        targets.attempts.filter((attempt) => attempt.hit).length,
      ),
    })
  return rows
}
