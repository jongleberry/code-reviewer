import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { storeCheckRun, type CheckRun } from './api-calls-check-run-fake-io.mts'

const BOT = 'reviewer[bot]'
const APP_SLUG = 'reviewer'

/** A pull request of the replay: what GitHub would answer, mutable so writes show in later reads. */
export type World = {
  repo: string
  pr: number
  head: string
  base: string
  author: string
  labels: string[]
  reviews: Array<{
    id: number
    html_url: string
    body: string
    user: { login: string }
    state: string
  }>
  checkRuns: CheckRun[]
  checkRunWrites: string[]
  files: Array<{ filename: string; status: string; additions: number; deletions: number }>
  diff: string
}

/** Applies gh's `-q` / `--jq` the way gh does (raw output), with the real `jq`. */
function jq(args: string[], body: unknown): string {
  const at = args.findIndex((arg) => arg === '-q' || arg === '--jq')
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  if (at === -1) return text
  const run = spawnSync('jq', ['-r', args[at + 1] as string], { input: text, encoding: 'utf8' })
  return run.stdout
}

export function respond(world: World, args: string[]): string {
  const [first, second] = args
  const joined = args.join(' ')
  if (first === 'pr' && second === 'view') {
    const fields = args[args.indexOf('--json') + 1]
    const object: Record<string, unknown> = {
      headRefOid: world.head,
      baseRefOid: world.base,
      baseRefName: 'main',
      labels: world.labels.map((name) => ({ name })),
    }
    return jq(args, Object.fromEntries((fields ?? '').split(',').map((f) => [f, object[f]])))
  }
  if (first === 'pr' && second === 'diff') return world.diff
  const path = args.find((arg, at) => at > 0 && /^(repos\/|graphql$)/u.test(arg)) ?? ''
  if (second === 'graphql') {
    const query = args.find((arg) => arg.startsWith('query=')) ?? ''
    if (query.includes('viewer')) return JSON.stringify({ data: { viewer: { login: 'jong' } } })
    const empty = {
      totalCount: 0,
      pageInfo: { hasPreviousPage: false, startCursor: null },
      nodes: [],
    }
    return JSON.stringify({
      data: {
        repository: {
          pullRequest: {
            title: 'Add a thing',
            body: 'Adds a thing.',
            headRefOid: world.head,
            baseRefOid: world.base,
            baseRefName: 'main',
            additions: 2,
            deletions: 0,
            author: { login: world.author, __typename: 'User' },
            closingIssuesReferences: { nodes: [] },
            reviews: {
              ...empty,
              totalCount: world.reviews.length,
              nodes: world.reviews.map((review) => ({
                author: { login: review.user.login, __typename: 'Bot' },
                body: review.body,
                state: review.state,
                submittedAt: '2026-12-01T00:00:00Z',
                url: review.html_url,
                comments: { nodes: [] },
              })),
            },
            reviewThreads: empty,
            comments: { nodes: [] },
            commits: { nodes: [{ commit: { oid: world.head, messageHeadline: 'Add a thing' } }] },
          },
        },
      },
    })
  }
  const method = args.includes('--method') ? args[args.indexOf('--method') + 1] : 'GET'
  const prPath = `repos/${world.repo}/pulls/${world.pr}`
  if (method === 'POST' && path === `${prPath}/reviews`) {
    const input = JSON.parse(readFileSync(args[args.indexOf('--input') + 1] as string, 'utf8')) as {
      body: string
    }
    const id = 9000 + world.reviews.length
    const html_url = `https://github.com/${world.repo}/pull/${world.pr}#pullrequestreview-${id}`
    world.reviews.push({ id, html_url, body: input.body, user: { login: BOT }, state: 'APPROVED' })
    return jq(args, { html_url })
  }
  if (path === prPath) {
    return jq(args, { user: { login: world.author }, merged: false, state: 'open' })
  }
  if (path.startsWith(`${prPath}/reviews`)) return jq(args, world.reviews)
  if (path.startsWith(`${prPath}/files`)) return jq(args, world.files)
  if (path.startsWith(`${prPath}/commits`)) {
    return jq(args, [
      {
        sha: world.head,
        author: { login: world.author },
        committer: { login: world.author },
        commit: { verification: { verified: true } },
      },
    ])
  }
  if (path === `repos/${world.repo}/labels/code-reviewer%3Areplies%3A${world.pr}`)
    throw new Error('HTTP 404')
  const issue = `repos/${world.repo}/issues/${world.pr}`
  if (path.startsWith(`${issue}/timeline`)) return jq(args, [])
  if (path.startsWith(`${issue}/labels`)) {
    const added = args.filter((arg) => arg.startsWith('labels[]=')).map((arg) => arg.slice(9))
    if (method === 'POST') world.labels.push(...added)
    if (method === 'DELETE') {
      const name = decodeURIComponent(path.slice(`${issue}/labels/`.length))
      world.labels = world.labels.filter((label) => label !== name)
    }
    return jq(
      args,
      world.labels.map((name) => ({ name })),
    )
  }
  const checks = `repos/${world.repo}/check-runs`
  if (path === checks) {
    const id = 7000 + world.checkRuns.length
    const html_url = `https://github.com/${world.repo}/runs/${id}`
    const created = {
      id,
      app: { slug: APP_SLUG },
      name: 'review',
      html_url,
      status: 'queued',
      conclusion: null,
      details_url: null,
      output: { title: null, summary: null },
    }
    storeCheckRun(created, args)
    world.checkRuns.push(created)
    world.checkRunWrites.push(joined)
    return jq(args, { html_url })
  }
  if (path.startsWith(`${checks}/`)) {
    const stored = world.checkRuns.find((run) => `${checks}/${run.id}` === path)
    if (stored === undefined) throw new Error(`replay has no check run for: gh ${joined}`)
    storeCheckRun(stored, args)
    world.checkRunWrites.push(joined)
    return jq(args, { html_url: stored.html_url })
  }
  if (path.includes('/check-runs?')) return jq(args, { check_runs: world.checkRuns })
  if (path === `repos/${world.repo}/contents`) return jq(args, [])
  if (path === `repos/${world.repo}/pulls?state=open&per_page=100`) return jq(args, [])
  if (path.startsWith(`repos/${world.repo}/pulls?`)) return jq(args, [])
  if (path === `repos/${world.repo}`) return jq(args, { default_branch: 'main' })
  throw new Error(`replay has no answer for: gh ${joined}`)
}

export function newWorld(): World {
  return {
    repo: 'acme/widgets',
    pr: 4,
    head: 'a'.repeat(40),
    base: 'c'.repeat(40),
    author: 'dev',
    labels: ['final-review:requested'],
    reviews: [],
    checkRuns: [],
    checkRunWrites: [],
    files: [{ filename: 'src/thing.ts', status: 'added', additions: 2, deletions: 0 }],
    diff: 'diff --git a/src/thing.ts b/src/thing.ts\n',
  }
}
