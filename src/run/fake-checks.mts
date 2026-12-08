import { vi } from 'vitest'

import type { RunTextCommand } from '../gh-cli/index.mts'

/** A check run as the reviewer wrote it: the `-f` fields of its create, merged with each update. */
type StoredRun = { id: number; [field: string]: string | number | undefined }

/** The checks GitHub holds in a test: written by the fake `gh`, read back by the same calls the reviewer makes. */
export type FakeChecks = {
  runs: StoredRun[]
  /** Every write, as `METHOD path`, in order. */
  writes: string[]
  /** When set, every write of a check or status throws this message. */
  failWrites: string | undefined
}

export function createChecks(): FakeChecks {
  return { runs: [], writes: [], failWrites: undefined }
}

/** The `-f key=value` fields of a write. */
function form(args: readonly string[]) {
  return Object.fromEntries(
    args
      .filter((_arg, at) => args[at - 1] === '-f')
      .map((arg) => [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)]),
  )
}

/** A stored run as the check-run lookup prints it, for the App `slug`. */
function listed(run: StoredRun, slug: string) {
  return JSON.stringify({
    id: run.id,
    slug,
    url: `https://github.example/check/${run.id}`,
    status: run.status,
    conclusion: run.conclusion,
    title: run['output[title]'],
    summary: run['output[summary]'],
    detailsUrl: run.details_url,
  })
}

/**
 * A `gh` that answers the check-run calls from `checks` as the App `own`: a create or update is
 * stored, a lookup reads the stored runs back, and any other call (a commit status, a thread
 * resolve) is accepted and answered with nothing.
 */
export function fakeGh(checks: FakeChecks, own: string): RunTextCommand {
  const slug = own.replace(/\[bot\]$/u, '')
  return vi.fn(async (args: readonly string[]) => {
    const path = args.find((arg) => arg.startsWith('repos/')) as string
    const method = args[args.indexOf('--method') + 1]
    if (args.includes('--method')) {
      checks.writes.push(`${method} ${path}`)
      if (checks.failWrites !== undefined) throw new Error(checks.failWrites)
    }
    const url = new URL(path, 'https://github.example/')
    const parts = url.pathname.split('/')
    if (method === 'POST' && parts[4] === 'check-runs') {
      const id = checks.runs.length + 1
      checks.runs.push({ id, ...form(args) })
      return `https://github.example/check/${id}\n`
    }
    if (method === 'PATCH') {
      const run = checks.runs.find((candidate) => candidate.id === Number(parts[5])) as StoredRun
      Object.assign(run, form(args))
      return `https://github.example/check/${parts[5]}\n`
    }
    return checks.runs
      .filter((run) => run.head_sha === parts[5] && run.name === url.searchParams.get('check_name'))
      .map((run) => listed(run, slug))
      .join('\n')
  })
}
