import { vi } from 'vitest'

import type { RunTextCommand } from '../gh-cli/index.mts'

type StoredRun = {
  id: number
  name: string
  head: string
  status: string
  conclusion: string | null
  title: string | null
  summary: string | null
  detailsUrl: string | null
}

type StoredStatus = { id: number; context: string; head: string; state: string; login: string }

/** The checks GitHub holds in a test: written by the fake `gh`, read back by the same calls the reviewer makes. */
export type FakeChecks = {
  runs: StoredRun[]
  statuses: StoredStatus[]
  /** Every write, as `METHOD path`, in order. */
  writes: string[]
  /** When set, every write of a check or status throws this message. */
  failWrites: string | undefined
  /** When set, every read of a check or status throws this message. */
  failReads: string | undefined
}

export function createChecks(): FakeChecks {
  return { runs: [], statuses: [], writes: [], failWrites: undefined, failReads: undefined }
}

/** The `-f key=value` fields of a write. */
function form(args: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    args.flatMap((arg, at) => {
      const split = args[at - 1] === '-f' ? arg.indexOf('=') : -1
      return split === -1 ? [] : [[arg.slice(0, split), arg.slice(split + 1)]]
    }),
  )
}

/**
 * A `gh` that answers the check-run and commit-status calls from `checks`, as the App's
 * (`slug` is its own) or as the `gh` login's (`login` creates statuses), and nothing else.
 */
export function fakeGh(checks: FakeChecks, mode: 'app' | 'gh', own: string): RunTextCommand {
  const slug = own.replace(/\[bot\]$/u, '')
  return vi.fn(async (args: readonly string[]) => {
    const path = args.find((arg) => arg.startsWith('repos/')) ?? ''
    const method = args.includes('--method') ? args[args.indexOf('--method') + 1] : 'GET'
    const fields = form(args)
    if (method !== 'GET') {
      checks.writes.push(`${method} ${path}`)
      if (checks.failWrites !== undefined) throw new Error(checks.failWrites)
    } else if (checks.failReads !== undefined && /\/(check-runs|statuses)/u.test(path)) {
      throw new Error(checks.failReads)
    }
    const statusPath = /^repos\/[^/]+\/[^/]+\/statuses\/([0-9a-f]+)$/u.exec(path)
    if (method === 'POST' && statusPath !== null) {
      checks.statuses.push({
        id: checks.statuses.length + 1,
        context: fields.context ?? '',
        head: statusPath[1] as string,
        state: fields.state ?? '',
        login: own,
      })
      return ''
    }
    if (method === 'POST' && path.endsWith('/check-runs')) {
      const id = checks.runs.length + 1
      checks.runs.push({
        id,
        name: fields.name ?? '',
        head: fields.head_sha ?? '',
        status: fields.status ?? '',
        conclusion: fields.conclusion ?? null,
        title: fields['output[title]'] ?? null,
        summary: fields['output[summary]'] ?? null,
        detailsUrl: fields.details_url ?? null,
      })
      return `https://github.example/check/${id}\n`
    }
    const patch = /\/check-runs\/(\d+)$/u.exec(path)
    if (method === 'PATCH' && patch !== null) {
      const run = checks.runs.find((candidate) => candidate.id === Number(patch[1]))
      if (run === undefined) throw new Error('HTTP 404')
      run.status = fields.status ?? run.status
      run.conclusion = fields.conclusion ?? run.conclusion
      run.title = fields['output[title]'] ?? run.title
      run.summary = fields['output[summary]'] ?? run.summary
      run.detailsUrl = fields.details_url ?? run.detailsUrl
      return `https://github.example/check/${run.id}\n`
    }
    const lookup = /^repos\/[^/]+\/[^/]+\/commits\/([0-9a-f]+)\/(check-runs|statuses)\?(.*)$/u.exec(
      path,
    )
    if (method === 'GET' && lookup !== null) {
      const [, head, kind, query] = lookup
      if (kind === 'check-runs') {
        const name = decodeURIComponent(/check_name=([^&]*)/u.exec(query as string)?.[1] ?? '')
        return checks.runs
          .filter((run) => run.head === head && run.name === name && mode === 'app')
          .map((run) =>
            JSON.stringify({ ...run, slug, url: `https://github.example/check/${run.id}` }),
          )
          .join('\n')
      }
      const context = /\.context == "([^"]*)"/u.exec(args.join(' '))?.[1]
      return [...checks.statuses]
        .reverse()
        .filter((status) => status.head === head && status.context === context)
        .map((status) =>
          JSON.stringify({ id: status.id, state: status.state, login: status.login }),
        )
        .join('\n')
    }
    return ''
  })
}
