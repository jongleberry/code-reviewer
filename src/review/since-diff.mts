/** What changed since the last reviewed SHA, from the compare API. */
export type SinceDiff = {
  /** The compare API's status: `ahead` when the reviewed SHA is an ancestor of the head; anything else means rewritten. */
  status: string
  /** History was rewritten: the figures below are how the pull request's own diff changed (see `own-change.mts`), not the compare API's. */
  rewritten?: true
  paths: string[]
  /** Changed lines outside generated files. */
  lines: number
  /** Changed lines of hand-written source: `lines` without tests and docs; absent means `lines` is used. */
  sourceLines?: number
  /** The compare API hit its file cap, so the real change is larger than `paths` shows. */
  truncated?: boolean
  /** Why the since patch could not be produced although the compare said `ahead`; the plan reviews in full. */
  unavailable?: string
  /** After a rewrite: the pull request's own diff renames these files, so it is not read as a follow-up (the plan reviews in full). */
  renames?: string[]
}

/** The changed lines of hand-written source, or every changed line when they were not told apart. */
export const sinceSourceLines = (since: SinceDiff): number => since.sourceLines ?? since.lines
