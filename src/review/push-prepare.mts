import type { PrepareIo } from './prepare-io.mts'
import { writePush, type PushFile } from './push-file.mts'
import type { PushKind } from './push-types.mts'
import type { Write } from './write-diff.mts'

/**
 * Classifies the push since the last trusted review in the `--tree` checkout and writes `push.json`
 * and the merge resolutions. `file` is undefined when there is no earlier review, the head did not
 * move, or there is no checkout to ask (then `kind` is too). With `lightOnly`, a push that is
 * `substantive` still reports its `kind` but writes nothing: the earlier review it was measured
 * against is not the pull request's own, so the review stays whole rather than scoped to the push.
 */
export async function preparePush(
  io: PrepareIo,
  out: string,
  write: Write,
  args: {
    tree?: string
    reviewedSha: string | null
    headSha: string
    baseSha: string
    lightOnly?: boolean
    /** The paths the pull request changes. */
    changed: ReadonlySet<string>
  },
): Promise<{ file: PushFile | undefined; kind: PushKind | undefined }> {
  const { tree, reviewedSha, headSha, baseSha } = args
  if (tree === undefined || reviewedSha === null || reviewedSha === headSha) {
    return { file: undefined, kind: undefined }
  }
  const inspection = await io.push(tree, { reviewedSha, headSha, baseSha })
  if (args.lightOnly === true && inspection.kind === 'substantive') {
    return { file: undefined, kind: inspection.kind }
  }
  return { file: writePush(out, inspection, args.changed, write), kind: inspection.kind }
}
