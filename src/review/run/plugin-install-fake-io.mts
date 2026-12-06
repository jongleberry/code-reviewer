import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A targeted check file as a rule skill declares it in `review-checks/`. */
export const checkFile = (
  name: string,
  when = 'A change to a thing.',
  body = 'Claim to test: it holds.',
): string => `---\nname: ${name}\nwhen: ${when}\n---\n\n${body}\n`

/** An install of `plugin` on disk: each skill directory to its SKILL.md name and its check files. */
export function installOf(
  plugin: string,
  skills: Record<string, { name?: string; checks?: Record<string, string> }>,
): { name: string; installPath: string } {
  const root = mkdtempSync(join(tmpdir(), 'plugin-install-'))
  dirs.push(root)
  for (const [dir, skill] of Object.entries(skills)) {
    const base = join(root, 'skills', dir)
    mkdirSync(base, { recursive: true })
    writeFileSync(
      join(base, 'SKILL.md'),
      `---\nname: ${skill.name ?? dir}\ndescription: A skill.\n---\n\nBody.\n`,
    )
    for (const [file, text] of Object.entries(skill.checks ?? {})) {
      mkdirSync(join(base, 'review-checks'), { recursive: true })
      writeFileSync(join(base, 'review-checks', file), text)
    }
  }
  return { name: plugin, installPath: root }
}
