import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { reviewCommand } from '../cli/command-review.mts'
import { claimCommand, prepareCommand } from '../cli/command-loop.mts'
import { createDefaultDeps } from '../cli/deps.mts'
import { checkRunFor } from '../cli/review-settings.mts'
import { postedStep, STARTED } from '../review/check-run.mts'
import { parseReviewInput } from '../review/finding.mts'
import { postFinalReview } from '../review/post.mts'
import { DEFAULT_RULE_PLUGINS } from '../review/plugins.mts'
import { runGit } from '../gh-cli/index.mts'
import { runCommand, type RunEnv } from './command.mts'
import { replay, type Replay } from './api-calls-fake-io.mts'
import { newWorld } from './api-calls-world-fake-io.mts'
import { stageRun } from './fixture-run.mts'

let root: string
let stdout: string[]

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
}

/** A repository with a base commit and a head commit, standing in for the pull request on GitHub. */
function origin(): { path: string; base: string; head: string } {
  const path = join(root, 'origin')
  mkdirSync(path)
  execFileSync('git', ['init', '--quiet', '-b', 'main', path])
  git(path, 'config', 'user.email', 'a@example.test')
  git(path, 'config', 'user.name', 'a')
  writeFileSync(join(path, 'README.md'), 'hello\n')
  git(path, 'add', '.')
  git(path, 'commit', '--quiet', '-m', 'base')
  const base = git(path, 'rev-parse', 'HEAD')
  mkdirSync(join(path, 'src'))
  writeFileSync(join(path, 'src', 'thing.ts'), 'export const a = 1\nexport const b = 2\n')
  git(path, 'add', '.')
  git(path, 'commit', '--quiet', '-m', 'Add a thing')
  return { path, base, head: git(path, 'rev-parse', 'HEAD') }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'api-calls-'))
  mkdirSync(join(root, 'tmp'))
  mkdirSync(join(root, 'config'))
  writeFileSync(
    join(root, 'config', 'acme.json'),
    JSON.stringify({ checkRun: { name: 'Code review' } }),
  )
  stdout = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout.push(String(chunk))
    return true
  })
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

/** One `run` of a pull request: every GitHub call the code makes, with the model steps left out. */
async function oneRun(mode: 'app' | 'gh'): Promise<Replay> {
  const repo = origin()
  const world = newWorld()
  world.head = repo.head
  world.base = repo.base
  const replayed = replay(world, mode)
  const env = {
    CODE_REVIEWER_STATE_DIR: join(root, 'state'),
    CODE_REVIEWER_CONFIG_DIR: join(root, 'config'),
    HOME: root,
  }
  // The rule plugins are what the machine has installed; a fixed list keeps the replay machine-independent.
  const plugins = DEFAULT_RULE_PLUGINS.map((name) => ({ id: `${name}@market`, version: '1.0.0' }))
  const deps = {
    ...createDefaultDeps(() => replayed.auth, env),
    pluginInfo: async () => ({
      enabled: plugins,
      installs: plugins.map(({ id }) => ({
        name: id.split('@')[0] as string,
        installPath: `/plugins/${id}`,
      })),
    }),
  }
  vi.mocked(reviewCommand).mockImplementation(async (values, pull, used) => {
    const { out, tree } = values as { out: string; tree: string }
    const resolved = { ...values, out, tree }
    const claimed = await claimCommand(resolved, () => pull, used)
    if (!claimed.claimed) return { ok: true, summary: { claimed: false, reason: 'lost' } }
    await prepareCommand(resolved, () => pull, used)
    const input = join(out, 'review.json')
    stageRun(out)
    const review = parseReviewInput(JSON.parse(readFileSync(input, 'utf8')))
    await postFinalReview(used.createIo(pull), review, world.head, { dryRun: true })
    return {
      ok: true,
      summary: {
        claimed: true,
        mode: 'full',
        verdict: 'Approve',
        review: input,
        headSha: world.head,
      },
    }
  })
  const runEnv: RunEnv = {
    env,
    tmp: join(root, 'tmp'),
    git: runGit,
    remote: () => repo.path,
    signals: process,
  }
  await runCommand({ repo: ['acme/widgets'], pr: '4' }, deps, runEnv)
  return replayed
}

/** How many calls went to `endpoint`, whatever the pool. */
const count = (replayed: Replay, endpoint: string) =>
  replayed.calls.filter((call) => call.endpoint === endpoint).length

describe('GitHub calls in one run of a new pull request (the model steps left out)', () => {
  it('under the App, uses the installation token only and never asks for a viewer', async () => {
    const replayed = await oneRun('app')
    expect(JSON.parse(stdout.join('')).outcome).toBe('posted')
    expect(replayed.calls.filter((call) => call.credential === 'user token')).toEqual([])
    expect(count(replayed, 'graphql viewer')).toBe(0)
    // The head and labels are read together 6 times.
    expect(count(replayed, 'pr view --json headRefOid,labels,title,body')).toBe(6)
    expect(count(replayed, 'GET pulls/N')).toBe(3)
    // The file list is read once for the head, and the post reuses the review list it checked.
    expect(count(replayed, 'GET pulls/N/files')).toBe(1)
    // One of these is the read for a pending review, made just before the post.
    expect(count(replayed, 'GET pulls/N/reviews')).toBe(6)
    const pools = (pool: string) => replayed.calls.filter((call) => call.pool === pool).length
    expect({ rest: pools('REST'), graphql: pools('GraphQL'), jwt: pools('App JWT') }).toEqual({
      rest: 25,
      graphql: 8,
      jwt: 3,
    })
  })

  it('completes the same check run twice with one write', async () => {
    const world = newWorld()
    const replayed = replay(world, 'app')
    const deps = createDefaultDeps(() => replayed.auth, {
      CODE_REVIEWER_CONFIG_DIR: join(root, 'config'),
      HOME: root,
    })
    const pull = { repo: world.repo, pr: world.pr }
    await checkRunFor(deps, pull, STARTED, world.head)
    const done = postedStep('Approve', ['https://example.test/review/1'])
    const first = await checkRunFor(deps, pull, done, world.head)
    const again = await checkRunFor(deps, pull, done, world.head)
    // One POST to start it, one PATCH to complete it; the repeat finds the same state and writes nothing.
    expect(world.checkRunWrites.map((write) => write.split(' ')[2])).toEqual(['POST', 'PATCH'])
    expect(again).toEqual(first)
    expect(world.checkRuns).toHaveLength(1)
  })

  it('under a gh login, looks the viewer up once', async () => {
    const replayed = await oneRun('gh')
    expect(count(replayed, 'graphql viewer')).toBe(1)
    expect(replayed.calls.every((call) => call.credential === 'user token')).toBe(true)
  })
})
