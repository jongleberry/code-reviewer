import { parseUnreviewed, type Unreviewed } from './unreviewed.mts'

/** The proposal to split a large change, for the person reading: one line, not collapsed. */
export function splitSection(proposal: string | undefined): string[] {
  return proposal === undefined ? [] : [`**Consider splitting this up:** ${proposal}`]
}

/** One line naming the repository's static checks, so a reader knows what this review did not look at. */
export function checksSection(checks: readonly string[] | undefined): string[] {
  return checks === undefined || checks.length === 0
    ? []
    : [`Repository checks the reviewer did not read: ${checks.join(', ')}.`]
}

/** The one line the posted review says; empty when nothing went unreviewed. */
export function unreviewedSection(unreviewed: Unreviewed | undefined): string[] {
  return unreviewed === undefined || unreviewed.count === 0
    ? []
    : [`${unreviewed.count} of ${unreviewed.total} files not reviewed.`]
}

const UNREVIEWED_RE = /^(\d+) of (\d+) files not reviewed\.$/mu

/** The count a posted review's {@link unreviewedSection} line states, or nothing. */
export function unreviewedFromBody(body: string): { unreviewed?: Unreviewed } {
  const match = UNREVIEWED_RE.exec(body)
  return match === null ? {} : parseUnreviewed({ count: Number(match[1]), total: Number(match[2]) })
}
