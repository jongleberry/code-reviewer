import type { Bump } from './bumps.mts'
import { compareRefs, versionOf } from './changelog-versions.mts'

/** Reads `<package>@<version>` and `<package>_v<version>`, which name their package, and a bare version. */
export function releaseOf(tag: string, ranges: readonly Bump[]) {
  const prefix = (bump: Bump) =>
    [bump.name + '@', bump.name + '_v'].find((item) => tag.startsWith(item))
  const owner = ranges.find(prefix)
  const version = versionOf(owner ? tag.slice((prefix(owner) as string).length) : tag)
  return { owner: owner?.name, version }
}

export function within(version: string, bump: Bump): boolean {
  return compareRefs(version, bump.old) > 0 && compareRefs(version, bump.next) <= 0
}

const numbers = (version: string) =>
  (versionOf(version) as string).split(/[.+-]/u, 3).map(Number) as [number, number, number]

/**
 * Whether `versions`, one package's releases, go back to the start of the range. Releases are listed
 * by date, so a backport to the old line may be newer than most of the range. Within a line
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
  // Counted from what was read: the pull request's author picks how far apart the majors are.
  const majors = new Set(
    versions.filter((version) => {
      const [at] = numbers(version)
      return version === at + '.0.0' && at > major && at <= nextMajor
    }),
  )
  return start && majors.size === nextMajor - major
}

/**
 * Whether the release tags read so far, newest first, hold every release of the bumped ranges. A
 * range with no release found is never complete: an older page may name its tags differently.
 */
export function rangesRead(tags: readonly string[], ranges: readonly Bump[]): boolean {
  const releases = tags.flatMap((tag) => {
    const { owner, version } = releaseOf(tag, ranges)
    return version === undefined ? [] : [{ owner, version }]
  })
  const versions = (owner?: string) =>
    releases.filter((release) => release.owner === owner).map((release) => release.version)
  return ranges.every((bump) => {
    // Tags that name the package and bare tags are numbered apart.
    const found = [versions(bump.name), versions()].filter((series) =>
      series.some((version) => within(version, bump)),
    )
    return found.length > 0 && found.every((series) => reachedStart(series, bump))
  })
}
