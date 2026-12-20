import type { Finding } from '../finding.mts'
import type { FocusOrigin } from '../focus.mts'
import type { FocusRun } from './focus-run.mts'

/**
 * The targeted check behind each verified finding, in the order of the verifier's output: the
 * `target:...` origin of the check whose call raised an input finding the output finding
 * confirms (`sources`, indexes into `findings`), else `null`. A call is found by identity, as
 * `keptFocus` does. A finding two different checks both raised, or one only the requester's
 * points or a pillar raised, has none.
 */
export function findingChecks(
  sources: readonly (readonly number[])[],
  findings: readonly Finding[],
  focus: Pick<FocusRun, 'answers' | 'calls'> | undefined,
): (FocusOrigin | null)[] {
  return sources.map((indexes) => {
    const checks = new Set<FocusOrigin>()
    for (const index of indexes) {
      const raised = findings[index]
      const call =
        raised === undefined ? undefined : focus?.calls.find((c) => c.findings.includes(raised))
      for (const at of call?.answers ?? []) {
        const origin = focus?.answers[at]?.origin
        if (origin !== undefined && origin !== 'requester') checks.add(origin)
      }
    }
    return checks.size === 1 ? ([...checks][0] as FocusOrigin) : null
  })
}
