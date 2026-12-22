import { existsSync, globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'

import { stageRuleSkills } from './stage-skills.mts'

const skill = fileURLToPath(
  new URL('./fixtures/stage-skills/skills/locks/SKILL.md', import.meta.url),
)

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const runDir = () => {
  const out = mkdtempSync(join(tmpdir(), 'stage-skills-'))
  dirs.push(out)
  return out
}

it('copies the skill and its references into the run directory and points at the copy', () => {
  const out = runDir()
  const [staged] = stageRuleSkills([{ name: 'team:locks', file: skill, description: 'd' }], out, [
    'team:locks',
  ])
  expect(staged).toEqual({
    name: 'team:locks',
    file: join(out, 'rule-skills', 'team', 'locks', 'SKILL.md'),
    description: 'd',
  })
  expect(readFileSync(staged?.file as string, 'utf8')).toBe(readFileSync(skill, 'utf8'))
  expect(
    readFileSync(join(out, 'rule-skills', 'team', 'locks', 'references', 'more.md'), 'utf8'),
  ).toContain('Never lock an ancestor.')
})

it('keeps an unselected skill out of reach of a wildcard over the selected ones', () => {
  const out = runDir()
  const skills = [
    { name: 'team:locks', file: skill },
    { name: 'other:locks', file: skill },
  ]
  const [chosen, other] = stageRuleSkills(skills, out, ['team:locks'])
  expect(globSync('rule-skills/*/*/SKILL.md', { cwd: out })).toEqual([
    join('rule-skills', 'team', 'locks', 'SKILL.md'),
  ])
  expect(other?.file).toBe(join(out, 'rule-skills', 'unselected', 'other', 'locks', 'SKILL.md'))
  expect(readFileSync(join(out, 'rule-skills', 'INDEX.md'), 'utf8')).toBe(
    `- team:locks (selected): ${chosen?.file}\n- other:locks: ${other?.file}\n`,
  )
})

it('keeps the installed path of a skill it cannot copy', () => {
  const missing = { name: 'team:gone', file: '/nonexistent/skills/gone/SKILL.md' }
  expect(stageRuleSkills([missing], runDir(), [])).toEqual([missing])
})

it('removes the index and copies when a rerun disables rule plugins', () => {
  const out = runDir()
  stageRuleSkills([{ name: 'team:locks', file: skill }], out, ['team:locks'])
  const index = join(out, 'rule-skills', 'INDEX.md')
  expect(readFileSync(index, 'utf8')).toContain('team:locks')
  stageRuleSkills([], out, [])
  expect(existsSync(index)).toBe(false)
  expect(existsSync(join(out, 'rule-skills', 'team', 'locks', 'SKILL.md'))).toBe(false)
})
