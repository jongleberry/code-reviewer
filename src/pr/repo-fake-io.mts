import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runGit, type RunTextCommand } from '../gh-cli/exec.mts'

const IDENTITY = ['-c', 'user.name=t', '-c', 'user.email=t@example.test']

/** A checkout whose `origin` is itself, with `main` and a pull request branch `pr`. */
export async function pullRepository() {
  const tree = mkdtempSync(join(tmpdir(), 'pr-library-'))
  const git = (...args: string[]) =>
    runGit(['-C', tree, ...IDENTITY, '-c', 'commit.gpgsign=false', ...args])
  const sha = async (ref: string) => (await git('rev-parse', ref)).trim()
  async function commit(name: string, text: string) {
    writeFileSync(join(tree, name), text)
    await git('add', name)
    await git('commit', '-q', '-m', name)
    return sha('HEAD')
  }
  await git('init', '-q', '-b', 'main')
  await git('config', 'uploadpack.allowAnySHA1InWant', 'true')
  await git('remote', 'add', 'origin', tree)
  await commit('feature.txt', 'a\nb\nc\nd\ne\nf\n')
  await git('checkout', '-q', '-b', 'pr')
  await commit('feature.txt', 'a\nB\nc\nd\ne\nf\n')
  /** Answers what GitHub says of the pull request now; any other call is a test failure. */
  const gh: RunTextCommand = async (args) => {
    if (args[0] !== 'pr' || args[1] !== 'view') throw new Error(`unexpected gh ${args.join(' ')}`)
    return JSON.stringify({
      baseRefName: 'main',
      baseRefOid: await sha('main'),
      headRefOid: await sha('pr'),
    })
  }
  return {
    tree,
    git,
    gh,
    sha,
    commit,
    remove: () => rmSync(tree, { recursive: true, force: true }),
  }
}
