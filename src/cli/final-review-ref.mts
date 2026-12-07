import { assertPullTarget, type PullTarget } from '../review/index.mts'

const SLUG = String.raw`[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+`
const SHORT = new RegExp(`^(${SLUG})#(\\d+)$`, 'u')
const URL_FORM = new RegExp(`^https://github\\.com/(${SLUG})/pull/(\\d+)(?:[/?#].*)?$`, 'u')
const BARE = /^#?(\d+)$/u

/**
 * A pull request named as `owner/repo#N`, a pull request URL, or (with `repo`) `#N` or `N`.
 * Throws a message naming the text when it is none of these.
 */
export function parsePullRef(text: string, repo: string | undefined): PullTarget {
  const full = SHORT.exec(text) ?? URL_FORM.exec(text)
  const bare = BARE.exec(text)
  const slug = full?.[1] ?? repo
  const number = full?.[2] ?? bare?.[1]
  if (number === undefined) {
    throw new Error(`"${text}" is not owner/repo#N or a pull request URL.`)
  }
  if (slug === undefined) {
    throw new Error(`"${text}" needs --repo owner/name, or write owner/repo#N.`)
  }
  const target = { repo: slug, pr: Number(number) }
  assertPullTarget(target)
  return target
}
