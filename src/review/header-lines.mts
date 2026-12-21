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
