import { cpSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/** Where the configured rule skills are copied in the run directory. */
export const STAGED_SKILLS_DIR = 'rule-skills'

const ruleSkillIndex = (out: string) => join(out, STAGED_SKILLS_DIR, 'INDEX.md')

export function ruleSkillPrompt(out: string): {
  withoutSkillTool?: string
  stagedSkills?: ReadonlyMap<string, string>
} {
  const index = ruleSkillIndex(out)
  return existsSync(index)
    ? {
        stagedSkills: new Map(
          readFileSync(index, 'utf8')
            .split('\n')
            .flatMap((line) => {
              const match = /^- (\S+?)(?: \(selected\))?: (.+\/SKILL\.md)$/u.exec(line)
              return match ? [[match[2] as string, match[1] as string] as const] : []
            }),
        ),
        withoutSkillTool: `For any required rule skill, including one that was not selected, read the SKILL.md listed in \`${index}\`.`,
      }
    : {}
}

/**
 * Copies each skill's directory (its `SKILL.md` and the reference files beside it) into
 * `out/rule-skills/<plugin>/<dir>` when selected, else `out/rule-skills/unselected/<plugin>/<dir>`,
 * and returns the skills with `file` pointing at the copy. The extra folder keeps a wildcard over
 * the selected skills from printing every installed one. Every harness may read the run directory,
 * but Grok may not read the installed plugin, so a step without a Skill tool reads the copy. A skill
 * whose copy fails keeps its installed path.
 */
export function stageRuleSkills<T extends { name: string; file: string }>(
  skills: readonly T[],
  out: string,
  selected: readonly string[],
): T[] {
  rmSync(join(out, STAGED_SKILLS_DIR), { recursive: true, force: true })
  const entries: string[] = []
  const staged = skills.map((skill) => {
    const plugin = skill.name.split(':')[0] as string
    const source = dirname(skill.file)
    const chosen = selected.includes(skill.name)
    const target = join(
      out,
      STAGED_SKILLS_DIR,
      ...(chosen ? [] : ['unselected']),
      plugin,
      basename(source),
    )
    try {
      cpSync(source, target, { recursive: true, dereference: true })
    } catch {
      return skill
    }
    const file = join(target, basename(skill.file))
    const marker = chosen ? ' (selected)' : ''
    entries.push(`- ${skill.name}${marker}: ${file}`)
    return { ...skill, file }
  })
  if (entries.length > 0) writeFileSync(ruleSkillIndex(out), entries.join('\n') + '\n')
  return staged
}
