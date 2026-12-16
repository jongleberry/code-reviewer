import { join } from 'node:path'

import type { ReviewDeps } from '../cli/deps.mts'
import { parseReviewInput, type PullTarget } from '../review/index.mts'
import { postCommand, type PostResult } from '../cli/command-post.mts'
import { PossibleSecret } from '../review/secrets.mts'
import { renderFindingBody } from '../review/render.mts'
import { headPaths, savePaths } from '../cli/head-paths.mts'
import { checkUnposted } from '../review/draft.mts'
import { resolveAnswers } from '../review/settings.mts'
import type { RunSettings } from '../review/rules/run-parse.mts'
import type { RunFacts } from './facts.mts'
import { holdDecision, type HoldDecision } from './hold.mts'
import type { RunFlags } from './preflight.mts'
import { HELD_FILE, readReleased, type HeldRecord } from './released.mts'

/** The held rules, or `--post hold`'s own reason, less the rules a person released earlier. */
export function decide(
  deps: ReviewDeps,
  flags: RunFlags,
  facts: RunFacts,
  settings: RunSettings,
): HoldDecision {
  if (flags.post === 'hold') {
    return { held: [{ rule: 'post-hold', why: '--post hold' }], attention: [], released: [] }
  }
  const released = readReleased(deps.tracker(), flags.pull.repo, flags.pull.pr)
  return holdDecision(facts, settings, released)
}

/**
 * Writes what a held run held for, so a later `post` of it counts as a release of those rules. It
 * keeps the `reviewId` of the review the hold was decided on (from the facts read for the decision,
 * not read again), so `post` releases only when the posted review is that one.
 */
export function recordHeld(
  deps: ReviewDeps,
  out: string,
  held: HoldDecision['held'],
  reviewId: string | null,
): void {
  const record: HeldRecord = {
    rules: held.map(({ rule }) => rule),
    ...(reviewId === null ? {} : { reviewId }),
  }
  deps.tracker().write(join(out, HELD_FILE), JSON.stringify(record))
}

// A configured hold needs the same scan as a real post, without posting or
// releasing any rules. A possible secret is never a releasable preference.
export async function postOrHold(
  deps: ReviewDeps,
  pull: PullTarget,
  values: { input: string; 'head-sha': string },
  held: HoldDecision['held'],
  tree?: string,
): Promise<(PostResult & { paths: ReadonlySet<string> }) | { secret?: PossibleSecret }> {
  const head = values['head-sha']
  const paths = await headPaths(deps, pull.repo, head, tree)
  let secret: PossibleSecret | undefined
  try {
    if (held.length === 0) return { ...(await postCommand(values, pull, deps, paths)), paths }
    const input = parseReviewInput(JSON.parse(deps.readFile(values.input)))
    if (!resolveAnswers(deps.configs(), pull.repo).enabled) input.answers = []
    // Without placement data we can still render the findings in the body.
    const files = await deps
      .createIo(pull)
      .listFiles(head)
      .catch(() => undefined)
    // Placement can change before release. Body-only rendering drops suggestions.
    const extra = input.findings.flatMap(({ suggestion }, i) =>
      suggestion === undefined ? [] : [{ source: `finding ${i + 1} suggestion`, text: suggestion }],
    )
    // A body block can be truncated where an inline comment would keep the entire finding.
    if (files === undefined) {
      input.findings.forEach((finding, i) => {
        if (finding.path !== undefined && finding.line !== undefined)
          extra.push({ source: `possible inline ${i + 1}`, text: renderFindingBody(finding) })
      })
    }
    for (const file of files ?? []) paths.add(file.filename)
    checkUnposted(input, head, files ?? [], paths, extra)
  } catch (error) {
    if (!(error instanceof PossibleSecret)) throw error
    secret = error
  }
  savePaths(deps, values.input, head, paths)
  return secret === undefined ? {} : { secret }
}
