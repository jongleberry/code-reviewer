import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished } from 'vitest'
import { runGit } from '../../../gh-cli/index.mts'
import { parseRepoConfig } from '../config.mts'
import { cloneCandidates } from '../sources.mts'
import { stageRuleSources } from '../stage.mts'

export async function fixture(manifest?: string) {
  const root = mkdtempSync(join(tmpdir(), 'linked repo-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const origin = join(root, 'acme', 'lib')
  const clones = join(root, 'clones')
  const name = "lib's café"
  const dir = join(clones, name)
  const out = join(root, 'run')
  const git = (...args: string[]) => runGit(['-C', origin, ...args])
  const commit = async (value: string) => {
    writeFileSync(join(origin, 'caller.ts'), value)
    writeFileSync(join(origin, 'AGENTS.md'), value)
    await git('add', '.')
    await git('-c', 'user.name=test', '-c', 'user.email=test@example.org', 'commit', '-qm', value)
    return (await git('rev-parse', 'HEAD')).trim()
  }
  await runGit(['init', '-q', '-b', 'trunk', origin])
  if (manifest) {
    mkdirSync(join(origin, manifest), { recursive: true })
    writeFileSync(join(origin, manifest, 'package.json'), '{"name":"@orchard/pear"}')
  }
  const old = await commit('old')
  await runGit(['clone', '-q', origin, dir])
  if (!manifest) await runGit(['clone', '-q', origin, join(clones, 'unused')])
  await runGit(['-C', dir, 'switch', '-qc', 'topic'])
  writeFileSync(join(dir, 'caller.ts'), 'uncommitted')
  symlinkSync(dir, join(origin, 'external'))
  symlinkSync('.', join(origin, 'root-alias'))
  for (const path of [
    'build',
    'fixtures',
    'packages/pkg/dist',
    'packages/pkg/vendor',
    'packages/pkg/test-cases',
  ]) {
    mkdirSync(join(origin, path), { recursive: true })
    writeFileSync(join(origin, path, 'ignored.ts'), 'ignored')
  }
  writeFileSync(join(origin, 'packages/pkg/app.wasm'), 'binary')
  writeFileSync(join(origin, 'packages/pkg/app.ts'), 'source')
  mkdirSync(join(origin, 'crates/lib/src/edge_index/build'), { recursive: true })
  writeFileSync(join(origin, 'crates/lib/src/edge_index/build/mod.rs'), 'implementation')
  const latest = await commit('new')
  const related = await cloneCandidates(clones, runGit, 'acme/app')
  const consumes = (repo: string) =>
    parseRepoConfig(JSON.stringify({ consumes: [{ repo }] }), 'config.json')
  const configs = {
    byRepo: new Map([
      ['acme/app', consumes('acme/lib')],
      ['acme/lib', consumes('acme/app')],
    ]),
    byOwner: new Map(),
    problems: [],
  }
  const stage = (diff = '', lock?: string, base?: string) =>
    stageRuleSources(out, {
      related,
      repoId: 'acme/app',
      configs,
      readBase: async (path) => (path === 'pnpm-lock.yaml' ? base : undefined),
      readHead: async (path) => (path === 'pnpm-lock.yaml' ? lock : undefined),
      diff,
      changedPaths: ['a'],
      missing: [],
    })
  const read = (file: string) => readFileSync(join(out, 'rules', file), 'utf8')
  return {
    related,
    stage,
    read,
    origin,
    dir,
    out,
    name,
    latest,
    old,
    tree: join('linked', name, 'tree'),
  }
}
