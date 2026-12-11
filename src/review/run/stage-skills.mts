import { cpSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/** Where the selected rule skills are copied in the run directory. */
export const STAGED_SKILLS_DIR = 'rule-skills'

/**
 * Copies each skill's directory (its `SKILL.md` and the reference files beside it) into
 * `out/rule-skills/<plugin>/<dir>` and returns the skills with `file` pointing at the copy. Every
 * harness may read the run directory, but OpenCode and Grok may not read the installed plugin, so
 * a step without a Skill tool reads the copy. A skill whose copy fails keeps its installed path.
 */
export function stageRuleSkills<T extends { name: string; file: string }>(
  skills: readonly T[],
  out: string,
): T[] {
  return skills.map((skill) => {
    const plugin = skill.name.split(':')[0] as string
    const source = dirname(skill.file)
    const target = join(out, STAGED_SKILLS_DIR, plugin, basename(source))
    try {
      cpSync(source, target, { recursive: true, dereference: true })
    } catch {
      return skill
    }
    return { ...skill, file: join(target, basename(skill.file)) }
  })
}
