import type { Bump } from './bumps.mts'
import { compareRefs, versionOf } from './changelog-versions.mts'

/** Reads `<package>@<version>` and `<package>_v<version>`, which name their package, and a bare version. */
export function releaseOf(tag: string, ranges: readonly Bump[]) {
  const prefix = (bump: Bump) =>
    [bump.name + '@', bump.name + '_v'].find((item) => tag.startsWith(item))
  const owner = ranges.find(prefix)
  const series = owner ? (prefix(owner) as string) : ''
  return { owner: owner?.name, series, version: versionOf(tag.slice(series.length)) }
}

export function within(version: string, bump: Bump): boolean {
  return compareRefs(version, bump.old) > 0 && compareRefs(version, bump.next) <= 0
}

const numbers = (version: string) =>
  (versionOf(version) as string).split(/[.+-]/u, 3).map(Number) as [number, number, number]

/**
 * Whether releases older than `versions`, one tag series, could still be in the range. Releases are
 * listed by date, so a backport to the old line may be newer than most of the range. Within a line
 * the order holds: patches follow one another, and so do the first releases of minors and majors.
 */
function reachedStart(versions: readonly string[], { old, next }: Bump): boolean {
  const [major, minor] = numbers(old)
  const [nextMajor, nextMinor] = numbers(next)
  const sameLine = major === nextMajor && minor === nextMinor
  const start = versions.some((version) => {
    const [at, line, patch] = numbers(version)
    if (at !== major || compareRefs(version, old) > 0) return false
    return sameLine ? line === minor : patch === 0
  })
  const majors = Array.from({ length: nextMajor - major }, (_, index) => major + index + 1)
  return start && majors.every((item) => versions.includes(item + '.0.0'))
}

/**
 * Whether the release tags read so far, newest first, hold every release of the bumped ranges. A
 * range with no release found is never complete: an older page may name its tags differently.
 */
export function rangesRead(tags: readonly string[], ranges: readonly Bump[]): boolean {
  const releases = tags.flatMap((tag) => {
    const { owner, series, version } = releaseOf(tag, ranges)
    return version === undefined ? [] : [{ owner, series, version }]
  })
  return ranges.every((bump) => {
    const own = releases.filter(({ owner }) => owner === undefined || owner === bump.name)
    const found = new Set(
      own.filter(({ version }) => within(version, bump)).map(({ series }) => series),
    )
    return (
      found.size > 0 &&
      [...found].every((series) =>
        reachedStart(
          own.filter((release) => release.series === series).map(({ version }) => version),
          bump,
        ),
      )
    )
  })
}
