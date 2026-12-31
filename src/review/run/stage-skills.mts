import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'

/** Where the configured rule skills are copied in the run directory. */
export const STAGED_SKILLS_DIR = 'rule-skills'
/** Holds every copy, so a relative link between two skills of a plugin resolves. */
const ALL_SKILLS_DIR = '_all'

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
 * `out/rule-skills/_all/<plugin>/<dir>` and returns the skills with `file` pointing at the copy. A
 * selected skill also gets a symlink at `out/rule-skills/<plugin>/<dir>`, so a wildcard over the
 * selected skills does not print every installed one. Every harness may read the run directory, but
 * Grok may not read the installed plugin, so a step without a Skill tool reads the copy. A skill
 * whose copy fails keeps its installed path.
 */
export function stageRuleSkills<T extends { name: string; file: string }>(
  skills: readonly T[],
  out: string,
  selected: readonly string[],
): T[] {
  const root = join(out, STAGED_SKILLS_DIR)
  rmSync(root, { recursive: true, force: true })
  const entries: string[] = []
  const staged = skills.map((skill) => {
    const plugin = skill.name.split(':')[0] as string
    const source = dirname(skill.file)
    const chosen = selected.includes(skill.name)
    const target = join(root, ALL_SKILLS_DIR, plugin, basename(source))
    try {
      cpSync(source, target, { recursive: true, dereference: true })
      if (chosen) {
        const link = join(root, plugin, basename(source))
        mkdirSync(dirname(link), { recursive: true })
        // Relative, so the link still holds when the run directory is moved.
        symlinkSync(relative(dirname(link), target), link)
      }
    } catch {
      return skill
    }
    const file = join(target, basename(skill.file))
    const marker = chosen ? ' (selected)' : ''
    entries.push(`- ${skill.name}${marker}: ${file}`)
    return { ...skill, file }
  })
  // The heading keeps the list out of another index's last section when a step prints both.
  if (entries.length > 0) {
    writeFileSync(ruleSkillIndex(out), ['# Rule skills', '', ...entries, ''].join('\n'))
  }
  return staged
}
