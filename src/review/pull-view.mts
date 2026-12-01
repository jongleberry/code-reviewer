import type { RunTextCommand } from '../gh-cli/index.mts'

type PullView = { headRefOid: string; labels: Array<{ name: string }> }

/**
 * One read of a pull request's head and labels. Reads that start together share a call; one that
 * starts after it settled reads again, so a check that guards against a moved head is never stale.
 */
export function createPullView(
  run: RunTextCommand,
  repo: string,
  pr: number,
): () => Promise<PullView> {
  let viewing: Promise<PullView> | undefined
  return () =>
    (viewing ??= run(['pr', 'view', String(pr), '-R', repo, '--json', 'headRefOid,labels'])
      .then((out) => JSON.parse(out) as PullView)
      .finally(() => {
        viewing = undefined
      }))
}
