import type { Pillar } from './pillar-name.mts'
import { DISPATCHED_PILLARS } from './pillar-name.mts'
import { NO_PILLARS } from './pillars-settings.mts'
import { applyPillarSettings } from './plan-pillars.mts'
import { securityPaths, type ModeChoice } from './mode.mts'
import type { PlanInput } from './plan.mts'
import { isDocsOnly, isTestOrDocsOnly } from './triggers.mts'

/** The built-in pillars a plan runs for a mode and change, and the configured pillars that run with them. */
export function selectPillars(input: PlanInput, choice: ModeChoice, paths: string[]) {
  const why = new Map<Pillar, string>()
  const run = new Set<Pillar>()
  const security = securityPaths(input, paths)
  const reasonFor = (text: string) => DISPATCHED_PILLARS.forEach((name) => why.set(name, text))
  if (choice.push !== undefined) {
    run.add('correctness')
    reasonFor('Light re-review of a push that only merges the base or rewrites history.')
  } else if (choice.sinceSha !== null) {
    run.add('correctness')
    for (const finding of input.context.unresolved) {
      const pillar = DISPATCHED_PILLARS.find((name) => name === finding.pillar)
      if (pillar !== undefined) run.add(pillar)
    }
    reasonFor('Low-effort follow-up without an open finding.')
  } else if (isDocsOnly(paths)) {
    run.add('rules')
    reasonFor('Docs-only change.')
  } else if (choice.mode === 'light') {
    run.add('rules').add('correctness')
    reasonFor('Light review.')
  } else {
    for (const name of ['rules', 'correctness', 'design', 'blast-radius'] as const) run.add(name)
    if (isTestOrDocsOnly(paths)) {
      run.delete('blast-radius')
      why.set('blast-radius', 'Test- or docs-only change.')
    }
  }
  if (security.length > 0) run.add('security')
  else why.set('security', why.get('security') ?? 'No security trigger paths changed.')
  if (choice.mode === 'full' && (input.history?.length ?? 0) > 0) run.add('history')
  else if (!why.has('history')) {
    why.set('history', input.history === undefined ? 'History not checked.' : 'No reverts found.')
  }
  const settings = input.pillars ?? NO_PILLARS
  const open = input.context.unresolved.map((finding) => finding.pillar)
  const apply = () =>
    applyPillarSettings(run, why, settings, {
      mode: choice.mode === 'light' ? 'light' : 'full',
      merge: choice.push !== undefined,
      open,
    })
  let extra = apply()
  // A follow-up or push whose light pillars are all disabled reviews the same change with the
  // enabled full pillars, at its own scope and effort.
  const lightFollowUp =
    choice.mode === 'light' && (choice.sinceSha !== null || choice.push !== undefined)
  const fellBack = lightFollowUp && run.size === 0 && extra.length === 0
  if (fellBack) {
    for (const name of ['rules', 'correctness', 'design', 'blast-radius'] as const) run.add(name)
    extra = apply()
  }
  return { run, why, security, extra, fellBack }
}
