import fs, { copyFileSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'

import type { Exec } from './exec.mts'
import { treeGitDir } from './snapshot-tree.mts'

/** Share whole packs only when every object is reachable from the pinned head or base.
 * A local clone of the entire cache could expose a later fix, even without its ref.
 */
export async function shareHistory(
  dir: string,
  repo: string,
  exec: Exec,
  pinned: readonly string[] = [],
): Promise<void> {
  const git = ['-C', dir]
  const objects = join(treeGitDir(dir), 'objects')
  const filtered = resolve(repo, 'snapshot-packs')
  mkdirSync(filtered, { recursive: true })
  function linkPack(source: string, stem: string) {
    for (const file of [stem + '.idx', stem + '.pack']) {
      const from = join(source, file)
      const to = join(objects, 'pack', file)
      try {
        fs.linkSync(from, to)
      } catch {
        // Some volumes cannot hardlink even within one filesystem.
        copyFileSync(from, to, fs.constants.COPYFILE_EXCL)
      }
    }
  }
  const reachable = await exec('git', [
    ...git,
    'rev-list',
    '--objects',
    '--no-object-names',
    '--all',
    ...pinned,
  ])
  const remaining = new Set(reachable.trim().split('\n'))
  for (const packs of [join(repo, 'objects', 'pack'), filtered]) {
    for (const index of readdirSync(packs)) {
      if (!index.endsWith('.idx')) continue
      const entries = await exec('git', ['show-index'], {
        stdinBytes: readFileSync(join(packs, index)),
      })
      const ids = entries
        .trim()
        .split('\n')
        .map((line) => line.split(' ')[1] as string)
      if (!ids.every((id) => remaining.has(id))) continue
      linkPack(packs, index.slice(0, -4))
      for (const id of ids) remaining.delete(id)
    }
  }
  // Cache the reachable subset of mixed packs and loose objects for subsequent cases.
  if (remaining.size > 0) {
    const hash = await exec('git', [...git, 'pack-objects', '--quiet', join(filtered, 'pack')], {
      stdin: [...remaining].join('\n') + '\n',
    })
    for (const id of hash.trim().split('\n')) linkPack(filtered, 'pack-' + id)
  }
  unlinkSync(join(objects, 'info', 'alternates'))
}
