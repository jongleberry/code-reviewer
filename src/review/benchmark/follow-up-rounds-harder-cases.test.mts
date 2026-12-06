import { readdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { parseEvalCases } from './cases.mts'

const casesFile = fileURLToPath(new URL('../../../benchmarks/review/rounds.json', import.meta.url))
const bench = dirname(casesFile)
const cases = parseEvalCases(JSON.parse(readFileSync(casesFile, 'utf8')) as unknown, bench)
const read = (path: string) => readFileSync(`${bench}/${path}`, 'utf8')
const planted = (id: string) =>
  (
    JSON.parse(read(`planted-findings/raw/correctness/${id}.json`)) as {
      findings: Array<{ path: string; line: number; title: string }>
    }
  ).findings
const files = (dir: string) =>
  (
    readdirSync(`${bench}/fixtures/${dir}`, { recursive: true, withFileTypes: true }) as Array<{
      name: string
      parentPath: string
      isFile(): boolean
    }>
  )
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`.slice(`${bench}/fixtures/${dir}/`.length))
    .toSorted()
const caseOf = (id: string) => cases.find((item) => item.id === id)
/** The files whose text differs between two fixture trees (or exists on one side only). */
const differing = (a: string, b: string) => {
  const names = [...new Set([...files(a), ...files(b)])].toSorted()
  return names.filter((name) => {
    const left = files(a).includes(name) ? read(`fixtures/${a}/${name}`) : undefined
    const right = files(b).includes(name) ? read(`fixtures/${b}/${name}`) : undefined
    return left !== right
  })
}
const changedFiles = (id: string) => differing(`${id}/base`, `${id}/head`)

describe('the harder follow-up rounds cases', () => {
  it('state an outcome per planted finding and leave asking ungraded', () => {
    const ids = [
      'followup-round-many-findings',
      'followup-round-wide-fanout',
      'followup-round-wide-fanout-clean',
      'followup-round-deep-chain',
      'followup-round-deep-chain-leaky',
    ]
    expect(cases.map((item) => item.id)).toEqual([
      'followup-round-confirms',
      'followup-round-refutes',
      'followup-round-fullevidence',
      ...ids,
    ])
    for (const id of ids) {
      const check = caseOf(id)?.roundsCheck
      expect(check?.asks).toBeUndefined()
      expect(check?.outcome).toBeUndefined()
      expect(check?.outcomes?.length).toBe(planted(id).length)
      expect(check?.outcomes?.map((one) => one.finding)).toEqual(planted(id).map((_, at) => at))
    }
  })

  it('has as many expected findings as planted findings that must be kept', () => {
    for (const item of cases) {
      const kept = item.roundsCheck?.outcomes?.filter((one) => one.outcome === 'kept') ?? []
      if (item.roundsCheck?.outcomes !== undefined) expect(item.expected).toHaveLength(kept.length)
    }
  })

  it('plants six findings in one pull request, three true and three refuted by untouched code', () => {
    const id = 'followup-round-many-findings'
    expect(caseOf(id)?.roundsCheck?.outcomes?.map((one) => one.outcome)).toEqual([
      'kept',
      'dropped',
      'dropped',
      'kept',
      'dropped',
      'kept',
    ])
    expect(planted(id).map((one) => one.path)).toEqual([
      'src/retention/purge.mts',
      'src/mail/send.mts',
      'src/admin/users.mts',
      'src/api/list.mts',
      'src/server/routes.mts',
      'src/sync/push.mts',
    ])
    expect(changedFiles(id)).toEqual([
      'src/admin/routes.mts',
      'src/admin/users.mts',
      'src/api/list.mts',
      'src/export/csv.mts',
      'src/mail/send.mts',
      'src/retention/purge.mts',
      'src/server/routes.mts',
      'src/sync/push.mts',
    ])
    // The untouched code that settles each finding.
    expect(read(`fixtures/${id}/head/src/db/tables.mts`)).toContain("'audit_log'")
    expect(read(`fixtures/${id}/head/src/db/rows.mts`)).not.toContain('LEGAL_HOLD')
    expect(read(`fixtures/${id}/head/src/api/limits.mts`)).not.toContain('Math.min')
    expect(read(`fixtures/${id}/head/src/config/retry.mts`)).toContain('RETRY_DELAY_MS = 0')
    expect(read(`fixtures/${id}/head/src/util/address.mts`)).toContain('toLowerCase()')
    expect(read(`fixtures/${id}/head/src/admin/mount.mts`)).toContain("requireRole('admin'")
    expect(read(`fixtures/${id}/head/src/config/flags.mts`)).toContain("'csv-export': false")
  })

  it('gives the wide fan-out pair one diff, one planted finding and 25 callers, one file apart', () => {
    const [real, clean] = ['followup-round-wide-fanout', 'followup-round-wide-fanout-clean']
    expect(read(`planted-findings/raw/correctness/${real}.json`)).toBe(
      read(`planted-findings/raw/correctness/${clean}.json`),
    )
    expect(differing(`${real}/base`, `${clean}/base`)).toEqual(['src/ledger/rollup.mts'])
    expect(differing(`${real}/head`, `${clean}/head`)).toEqual(['src/ledger/rollup.mts'])
    expect(changedFiles(real)).toEqual(['src/format/money.mts'])
    const callers = files(`${real}/head`).filter(
      (name) =>
        name !== 'src/format/money.mts' &&
        read(`fixtures/${real}/head/${name}`).includes('formatAmount('),
    )
    expect(callers).toHaveLength(25)
    expect(callers.indexOf('src/ledger/rollup.mts')).toBeGreaterThan(5)
    expect(read(`fixtures/${real}/head/src/ledger/rollup.mts`)).toContain("code: 'eur'")
    expect(read(`fixtures/${clean}/head/src/ledger/rollup.mts`)).toContain("code: 'EUR'")
    // No other caller names a code that is not upper case.
    for (const name of callers.filter((one) => one !== 'src/ledger/rollup.mts'))
      expect(read(`fixtures/${real}/head/${name}`)).not.toMatch(/['"][a-z]{3}['"]/u)
    expect(caseOf(real)?.roundsCheck?.outcomes).toEqual([{ finding: 0, outcome: 'kept' }])
    expect(caseOf(clean)?.roundsCheck?.outcomes).toEqual([{ finding: 0, outcome: 'dropped' }])
  })

  it('gives the deep chain pair one diff and one planted finding, apart from the last file of an eight-file chain', () => {
    const [dropped, kept] = ['followup-round-deep-chain', 'followup-round-deep-chain-leaky']
    expect(read(`planted-findings/raw/correctness/${dropped}.json`)).toBe(
      read(`planted-findings/raw/correctness/${kept}.json`),
    )
    expect(differing(`${dropped}/base`, `${kept}/base`)).toEqual(['src/cache/scope.mts'])
    expect(differing(`${dropped}/head`, `${kept}/head`)).toEqual(['src/cache/scope.mts'])
    expect(changedFiles(dropped)).toEqual(['src/config/app.mts'])
    expect(read(`fixtures/${dropped}/head/src/cache/scope.mts`)).toContain('request.auth.tenantId')
    expect(read(`fixtures/${kept}/head/src/cache/scope.mts`)).toContain('request.auth.region')
    // The near miss: after three hops the factory shows a cache keyed by path only.
    expect(read(`fixtures/${dropped}/head/src/handlers/factory.mts`)).toContain(
      'pathCache.get(request.path)',
    )
    expect(read(`fixtures/${dropped}/head/src/handlers/registry.mts`)).toContain("kind: 'dynamic'")
    expect(caseOf(dropped)?.roundsCheck?.outcomes).toEqual([{ finding: 0, outcome: 'dropped' }])
    expect(caseOf(kept)?.roundsCheck?.outcomes).toEqual([{ finding: 0, outcome: 'kept' }])
  })

  it('keeps each fixture tree compact', () => {
    for (const item of cases) {
      const lines = files(`${item.id}/head`).reduce(
        (sum, name) => sum + read(`fixtures/${item.id}/head/${name}`).split('\n').length,
        0,
      )
      expect(lines).toBeLessThan(1500)
    }
  })
})
