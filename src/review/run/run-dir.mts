import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { readDependencies } from '../dependency.mts'
import type { ReviewPlan } from '../plan.mts'
import { isIntentFile } from '../prepare-intent.mts'
import { isSummaryFile } from '../prepare-summaries.mts'
import { readCarriedFile } from '../carried-file.mts'
import { readIssues } from '../issues.mts'
import { readDocs } from '../related-docs-file.mts'
import { readPushFile } from '../push-file.mts'
import { readStackFile } from '../stack-file.mts'
import type { RunDir } from './pillar-prompt.mts'

/** The run directory as the pillars and the verifier see it: what `prepare` wrote there. */
export function runDir(
  out: string,
  {
    plan,
    written = [],
  }: { plan: Pick<ReviewPlan, 'sinceSha' | 'sinceRewritten'>; written?: readonly string[] },
  rulePlugins?: readonly string[],
): RunDir {
  return {
    rulePlugins,
    out,
    sinceSha: plan.sinceSha,
    sinceRewritten: plan.sinceRewritten === true,
    intentFiles: written.filter(isIntentFile),
    summaryFiles: written.filter(isSummaryFile),
    hasRules: existsSync(join(out, 'rules', 'INDEX.md')),
    stack: readStackFile(out),
    push: readPushFile(out),
    carried: readCarriedFile(out),
    dependencies: readDependencies(out),
    issues: readIssues(out),
    docs: readDocs(out),
  }
}
