import type { RunTextCommand } from '../gh-cli/index.mts'

type PullView = {
  headRefOid: string
  labels: Array<{ name: string }>
  title?: string
  body?: string
}

/**
 * One read of a pull request's head, labels, title and description. Reads that start together share a call; one that
 * starts after it settled reads again, so a check that guards against a moved head is never stale.
 */
export function createPullView(
  run: RunTextCommand,
  repo: string,
  pr: number,
): () => Promise<PullView> {
  let viewing: Promise<PullView> | undefined
  return () =>
    (viewing ??= run([
      'pr',
      'view',
      String(pr),
      '-R',
      repo,
      '--json',
      'headRefOid,labels,title,body',
    ])
      .then((out) => JSON.parse(out) as PullView)
      .finally(() => {
        viewing = undefined
      }))
}
