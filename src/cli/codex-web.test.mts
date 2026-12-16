import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appRunner } from '../gh-cli/auth.mts'
import { runGh } from '../gh-cli/exec.mts'
import { expect, it, vi } from 'vitest'
import { fakeExec } from '../harness/codex-fake-io.mts'
import { READ_ONLY } from '../harness/types.mts'
import { parseModelOverrides } from '../review/model-overrides.mts'
import { resolveModelPlan, runModelStep } from '../review/models.mts'
import { parseModels } from '../review/rules/models-parse.mts'
import { codexWebTrust } from './codex-web.mts'

const target = { repo: 'acme/widgets', pr: 42 }
const steps = parseModelOverrides([
  'pillars=codex:gpt-x+outside+web',
  'pillars=codex:offline+outside',
])
const plan = resolveModelPlan(
  parseModels({ steps, webAccessBots: ['dependabot[bot]'] }, 'models', []),
)
const step = { keys: ['pillars'], fallback: 'medium' as const }
const request = {
  cwd: '/snap',
  label: 'correctness',
  prompt: 'With references',
  offlinePrompt: () => 'Offline',
  schema: { type: 'object' },
  maxTurns: 4,
  can: { ...READ_ONLY, web: ['docs.example.org'] },
}

it.each([
  ['OWNER', 'alice', 'User'],
  ['MEMBER', 'alice', 'User'],
  ['COLLABORATOR', 'alice', 'User'],
  ['NONE', 'dependabot[bot]', 'Bot'],
])('refuses web access even for trusted %s %s', async (association, login, type) => {
  const gh = vi.fn(async () =>
    JSON.stringify({ author_association: association, user: { login, type } }),
  )
  const codexWeb = await codexWebTrust({ runner: () => gh }, target, plan)
  expect(gh).toHaveBeenCalledWith(['api', 'repos/acme/widgets/pulls/42'], expect.any(AbortSignal))
  const exec = fakeExec('{}')
  const { ran } = await runModelStep({ plan, codexWeb }, step, request, exec)
  expect(codexWeb).toBe('trusted')
  expect(ran.model).toBe('offline')
  expect(ran.skipped?.[0]?.why).toContain('Unix sockets')
  expect(ran.webOmitted).toBe(true)
  const args = exec.mock.calls[0]![1]
  expect(args).toContain('permissions.reviewer.network.enabled=false')
  expect(args).toContain('Offline')
  await runModelStep({ plan, codexWeb }, step, { ...request, can: READ_ONLY }, exec)
  const offline = exec.mock.calls[1]![1]
  expect(offline).toContain('permissions.reviewer.network.enabled=false')
  const filesystem = args.find((arg) => arg.startsWith('permissions.reviewer.filesystem='))
  expect(filesystem).toContain('"/snap"="read"')
  expect(filesystem).not.toMatch(/\.(ssh|aws|config\/gh)/u)
})

it('reads trust again and records the skip before running the offline fallback', async () => {
  const gh = vi
    .fn<() => Promise<string>>()
    .mockResolvedValueOnce('{"author_association":"MEMBER"}')
    .mockResolvedValueOnce(
      '{"author_association":"CONTRIBUTOR","user":{"login":"alice","type":"User"}}',
    )
    .mockRejectedValueOnce(new Error('offline'))
  const deps = { runner: () => gh }
  expect(await codexWebTrust(deps, target, plan)).toBe('trusted')
  for (const why of ['untrusted PR author', 'trust unavailable']) {
    const codexWeb = await codexWebTrust(deps, target, plan)
    const exec = fakeExec('{}')
    const { ran } = await runModelStep({ plan, codexWeb }, step, request, exec)
    expect(ran.model).toBe('offline')
    expect(ran.skipped?.[0]?.why).toContain(why)
    expect(exec).toHaveBeenCalledTimes(1)
    expect(exec.mock.calls[0]![1]).toContain('permissions.reviewer.network.enabled=false')
  }
})

it('keeps a single-candidate review running offline after the trust skip', async () => {
  const only = resolveModelPlan(undefined, parseModelOverrides(['pillars=codex:gpt-x+outside+web']))
  const exec = fakeExec('{}')
  const { ran } = await runModelStep({ plan: only, codexWeb: 'untrusted' }, step, request, exec)
  expect(ran.skipped?.[0]?.why).toContain('untrusted PR author')
  expect(ran.webOmitted).toBe(true)
  expect(exec.mock.calls[0]![1]).toContain('Offline')
  expect(exec.mock.calls[0]![1]).toContain('permissions.reviewer.network.enabled=false')
})

it('rejects invalid web grants and bot names', () => {
  const problems: string[] = []
  expect(
    parseModels(
      {
        steps: { pillars: [{ harness: 'codex', model: 'm', webAccess: false }] },
        webAccessBots: ['alice'],
      },
      'models',
      problems,
    ),
  ).toBeUndefined()
  expect(problems).toEqual([
    expect.stringContaining('"webAccess"'),
    expect.stringContaining('webAccessBots'),
  ])
  expect(() => parseModelOverrides(['pillars=claude:m+web'])).toThrow('+web requires codex')
})

it('does not trust a bot outside the machine allowlist', async () => {
  const runner = () => async () =>
    '{"author_association":"NONE","user":{"type":"Bot","login":"other[bot]"}}'
  expect(await codexWebTrust({ runner }, target, plan)).toBe('untrusted')
  expect(await codexWebTrust({ runner }, target, resolveModelPlan(undefined, steps))).toBe(
    'untrusted',
  )
})

it('rejects web access without the read opt-in before a verifier runs', () => {
  const problems: string[] = []
  const verifier = [{ harness: 'codex', model: 'gpt-x', webAccess: true }]
  expect(parseModels({ steps: { verifier } }, 'models', problems)).toBeUndefined()
  expect(problems).toEqual([expect.stringContaining('readsOutsideCheckout: true')])
  expect(() => parseModelOverrides(['verifier=codex:gpt-x+web'])).toThrow('+outside')
})

it.skipIf(process.platform === 'win32').each(['login', 'app'])(
  'kills stalled gh and records the offline fallback with %s auth',
  async (mode) => {
    const dir = mkdtempSync(join(tmpdir(), 'codex-trust-'))
    try {
      writeFileSync(
        join(dir, 'gh'),
        `#!/bin/sh
trap '' TERM
echo "$$" > "$0.pid"
exec sleep 30
`,
        { mode: 0o755 },
      )
      vi.stubEnv('PATH', `${dir}:${process.env.PATH}`)
      const runner =
        mode === 'login' ? () => runGh : () => appRunner(async () => 'fake', 'acme', 'widgets')
      const codexWeb = await codexWebTrust({ runner }, target, plan, 1000)
      expect(codexWeb).toBe('unavailable')
      const pid = Number(readFileSync(join(dir, 'gh.pid'), 'utf8'))
      await vi.waitFor(() =>
        expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' })),
      )
      const exec = fakeExec('{}')
      const { ran } = await runModelStep({ plan, codexWeb }, step, request, exec)
      expect(ran.model).toBe('offline')
      expect(ran.skipped?.[0]?.why).toContain('trust unavailable')
      expect(exec.mock.calls[0]![1]).toContain('permissions.reviewer.network.enabled=false')
    } finally {
      vi.unstubAllEnvs()
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

it('cancels a stalled App token lookup before gh starts', async () => {
  const exec = vi.fn()
  const tokens = vi.fn(async () => new Promise<string>(() => {}))
  const runner = () => appRunner(tokens, 'acme', 'widgets', exec)
  expect(await codexWebTrust({ runner }, target, plan, 10)).toBe('unavailable')
  expect(tokens).toHaveBeenCalledWith('acme', 'widgets', expect.objectContaining({ aborted: true }))
  expect(exec).not.toHaveBeenCalled()
})
