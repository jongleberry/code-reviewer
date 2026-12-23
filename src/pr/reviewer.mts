import type { RunTextCommand } from '../gh-cli/exec.mts'
import { resolveTrustedAuthors, type TrustedAuthors } from '../review/trust.mts'
import { reviewFormat, type ReviewFormat } from './review-format.mts'

/** Which reviews on a pull request are the caller's own. Two systems on one pull request need different markers or logins. */
export type ReviewerConfig = {
  /**
   * The logins that post the reviews. Default: the login `gh` uses. A GitHub App's token cannot
   * tell, so name its login exactly: a review posted by a login not named here is not found again.
   */
  logins?: readonly string[] | undefined
  /**
   * The system's name in the hidden markers it puts in its reviews (`reviewMarker`). Only marked
   * reviews count then. `final-review` reads the reviews code-reviewer posts. Without a name every
   * review of the logins counts, and the commit and state come from GitHub.
   */
  marker?: string | undefined
}

export type Reviewer = { logins: TrustedAuthors; format: ReviewFormat }

export async function resolveReviewer(
  config: ReviewerConfig,
  gh: RunTextCommand,
): Promise<Reviewer> {
  const format = reviewFormat(config.marker)
  const logins =
    config.logins === undefined
      ? await resolveTrustedAuthors(gh, async () => undefined)
      : new Set(config.logins)
  // Without a login anyone's review would have to count, or none.
  if (logins.size === 0) {
    throw new Error('Could not tell which login posts the reviews: name it in `reviewer.logins`.')
  }
  return { logins, format }
}
