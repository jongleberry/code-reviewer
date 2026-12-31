import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { renderIndex } from '../rules/index-render.mts'
import { stageRuleSkills } from './stage-skills.mts'

const skill = fileURLToPath(
  new URL('./fixtures/stage-skills/skills/locks/SKILL.md', import.meta.url),
)

const linked = ['alpha', 'beta', 'gamma'].map((name) => ({
  name: `team:${name}`,
  file: fileURLToPath(new URL(`./fixtures/stage-skills-links/${name}/SKILL.md`, import.meta.url)),
}))

/** The selected-only wildcard as a step's shell expands it, following the symlinked skill folders. */
const wildcard = (out: string) =>
  execFileSync('sh', ['-c', 'echo rule-skills/*/*/SKILL.md'], { cwd: out, encoding: 'utf8' }).trim()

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
    file: join(out, 'rule-skills', '_all', 'team', 'locks', 'SKILL.md'),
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
  expect(wildcard(out)).toBe('rule-skills/team/locks/SKILL.md')
  expect(other?.file).toBe(join(out, 'rule-skills', '_all', 'other', 'locks', 'SKILL.md'))
  expect(readFileSync(join(out, 'rule-skills', 'INDEX.md'), 'utf8')).toBe(
    `# Rule skills\n\n- team:locks (selected): ${chosen?.file}\n- other:locks: ${other?.file}\n`,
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

describe('links between skills of one plugin', () => {
  // `alpha` is selected; `beta` and `gamma` are not.
  it.each([
    ['selected to unselected', 'alpha/SKILL.md', '../beta/references/more.md'],
    ['selected to unselected, from a reference', 'alpha/references/more.md', '../../beta/SKILL.md'],
    ['unselected to selected', 'beta/SKILL.md', '../alpha/references/more.md'],
    ['unselected to selected, from a reference', 'beta/references/more.md', '../../alpha/SKILL.md'],
    ['unselected to unselected', 'beta/SKILL.md', '../gamma/references/more.md'],
    [
      'unselected to unselected, from a reference',
      'gamma/references/more.md',
      '../../beta/SKILL.md',
    ],
  ])('resolve %s', (_, from, link) => {
    const out = runDir()
    stageRuleSkills(linked, out, ['team:alpha'])
    const file = join(out, 'rule-skills', '_all', 'team', from)
    expect(readFileSync(file, 'utf8')).toContain(`](${link})`)
    expect(existsSync(join(dirname(file), link))).toBe(true)
  })

  it('resolve on disk from the selected-only path', () => {
    const out = runDir()
    stageRuleSkills(linked, out, ['team:alpha'])
    expect(wildcard(out)).toBe('rule-skills/team/alpha/SKILL.md')
    // Not `join`, which would drop `alpha/..` before the file system follows the symlink.
    expect(existsSync(`${out}/rule-skills/team/alpha/../beta/references/more.md`)).toBe(true)
  })
})

it('keeps staged skills out of the Missing section of an index printed before theirs', () => {
  const out = runDir()
  stageRuleSkills(linked, out, ['team:alpha'])
  const rules = renderIndex({ changelogs: [], deps: [], consumers: [], missing: ['a changelog'] })
  const printed = rules + readFileSync(join(out, 'rule-skills', 'INDEX.md'), 'utf8')
  const missing = printed.split(/^(?=#)/mu).find((section) => section.startsWith('## Missing'))
  expect(missing?.trim()).toBe('## Missing\n\n- a changelog')
  expect(printed).toContain('- team:alpha (selected): ')
})
