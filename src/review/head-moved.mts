import { ReviewError } from './finding.mts'

/** The pull request head is not the one the review covers; the new head needs its own review. */
export class HeadMovedError extends ReviewError {
  constructor(current: string, reviewed: string) {
    super(`Pull request head is ${current}, not the reviewed ${reviewed}; re-review the new head.`)
    this.name = 'HeadMovedError'
  }
}
