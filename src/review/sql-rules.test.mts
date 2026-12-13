import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect } from 'vitest'

it.skipIf(!process.env.CI && spawnSync('ast-grep', ['--version']).error !== undefined)(
  'finds SQL constructs with the config offered to select',
  ({ onTestFinished }) => {
    const dir = mkdtempSync(join(tmpdir(), 'sql-rules-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    const file = join(dir, 'feed.mts')
    writeFileSync(
      file,
      [
        'const a = sql`select 1`',
        'const b = sql<Row>`select 2`',
        'db.query("select 3")',
        'db.selectFrom("users")',
        'const c = "SELECT id FROM users"',
        'map.query(key)',
      ].join('\n'),
    )
    const output = execFileSync(
      'ast-grep',
      ['scan', '--config', 'ast-rules/sql/sgconfig.yml', '--json', '--', file],
      { encoding: 'utf8' },
    )
    const hits: { ruleId: string }[] = JSON.parse(output)
    expect(hits.map((hit) => hit.ruleId).sort()).toEqual([
      'sql-builder-call',
      'sql-query-argument',
      'sql-statement-literal',
      'sql-tagged-template',
      'sql-tagged-template-generic',
    ])
  },
)
