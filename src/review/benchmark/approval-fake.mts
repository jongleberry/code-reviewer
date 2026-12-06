import { readFileSync } from 'node:fs'

import type { VerifierBenchDeps } from './verifier-snapshot.mts'

export const SHA_A = 'a'.repeat(40)
export const SHA_B = 'b'.repeat(40)
export const PLUGINS = JSON.stringify([{ id: 'rules@m', version: '1.0.0', enabled: true }])
export const CLAIM = 'The imports are out of rustfmt order, so the format check fails.'

export const CASES = [
  {
    id: 'ac',
    repo: 'acme/widgets',
    pr: 1,
    title: 'Move it',
    baseSha: SHA_A,
    headSha: SHA_B,
    kind: 'negative',
    reason: '',
    expected: [],
    approvalCheck: {
      pullRequestSummary: 'Moves it.',
      summary: 'Nothing found.',
      unwanted: [{ claim: CLAIM }],
    },
  },
  {
    id: 'exp',
    repo: 'acme/widgets',
    pr: 3,
    title: 'Cache it',
    baseSha: SHA_A,
    headSha: SHA_B,
    kind: 'positive',
    reason: '',
    expected: [
      {
        pillar: 'correctness',
        severity: 'high',
        path: 'a.ts',
        claim: 'The cache outlives a delete.',
      },
    ],
    approvalCheck: {
      pullRequestSummary: 'Caches it.',
      summary: 'Two nits.',
      findings: [{ pillar: 'rules', severity: 'low', title: 'Nit in the docs', body: 'Fix.' }],
      dropped: [
        {
          finding: {
            pillar: 'design',
            severity: 'medium',
            title: 'Speculative cache',
            body: 'Maybe.',
          },
          reason: 'Not shown by the diff.',
        },
      ],
      ran: ['rules', 'design'],
      skipped: [{ pillar: 'history', reason: 'No reverts found.' }],
    },
  },
  {
    id: 'loud',
    repo: 'acme/widgets',
    pr: 4,
    title: 'Loud',
    baseSha: SHA_A,
    headSha: SHA_B,
    kind: 'negative',
    reason: '',
    expected: [],
    approvalCheck: {
      pullRequestSummary: 'Loud.',
      summary: 'Has a high finding.',
      findings: [{ pillar: 'rules', severity: 'high', title: 'Already high', body: 'No.' }],
      unwanted: [{ claim: CLAIM }],
    },
  },
  {
    id: 'plain',
    repo: 'acme/widgets',
    pr: 2,
    title: 'Plain',
    baseSha: SHA_A,
    headSha: SHA_B,
    kind: 'negative',
    reason: '',
    expected: [],
  },
]

export const FALSE_FINDING = {
  pillar: 'rules',
  severity: 'high',
  title: 'Imports are out of order',
  body: 'CI fails.',
}

export const ask = (structured: unknown, cost = 0.3) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: cost,
    num_turns: 2,
    structured_output: structured,
  })

export function harness(
  answer: (prompt: string, model: string) => string,
  broken: { plugins?: true; judge?: true } = {},
) {
  const store = new Map<string, string>([
    ['cases.json', JSON.stringify(CASES)],
    ['/snap/ac/.review/files.md', 'INDEX TEXT'],
    ['/snap/ac/.review/pr.md', 'PR TEXT'],
    ['/snap/exp/.review/files.md', 'INDEX TEXT'],
    ['/snap/exp/.review/pr.md', 'PR TEXT'],
    ['/snap/loud/.review/files.md', 'INDEX TEXT'],
    ['/snap/loud/.review/pr.md', 'PR TEXT'],
  ])
  const calls: Array<{ prompt: string; model: string }> = []
  const judged: string[] = []
  const logs: string[] = []
  const staged: string[] = []
  const deps: VerifierBenchDeps = {
    exec: async (command, args) => {
      if (command === 'git') return 'abc1234\n'
      if (args[0] === 'plugin') {
        if (broken.plugins) throw new Error('claude plugin list failed')
        return PLUGINS
      }
      const prompt = args[args.indexOf('-p') + 1] as string
      const model = args[args.indexOf('--model') + 1] as string
      if (prompt.includes('You grade a code reviewer')) {
        judged.push(model)
        if (broken.judge) throw new Error('judge down')
        const raised =
          prompt.includes('Imports are out of order') || prompt.includes('Cache outlives')
        return ask({ matches: [{ expected: 0, finding: raised ? 0 : null }] })
      }
      calls.push({ prompt, model })
      return answer(prompt, model)
    },
    readFile: (path) => {
      const text = store.get(path)
      if (text === undefined) return readFileSync(path, 'utf8')
      return text
    },
    writeFile: (path, text) => void store.set(path, text),
    exists: (path) => store.has(path),
    log: (line) => void logs.push(line),
    prepare: async (item) => ({ dir: `/snap/${item.id}`, diff: '', body: '' }),
    stageRules: async (item) => {
      staged.push(item.id)
      store.set(`/snap/${item.id}/.review/rules/INDEX.md`, 'RULES')
      return `digest-${item.id}`
    },
  }
  return { deps, store, calls, judged, logs, staged }
}
