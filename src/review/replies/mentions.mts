const EXTENSIONLESS =
  'Dockerfile|Makefile|Jenkinsfile|Procfile|Gemfile|Rakefile|Vagrantfile|CODEOWNERS'
/**
 * Path-like names in a text, in the characters a file name holds: a name with an extension, or one
 * without: a known extensionless name (`Dockerfile`) or a dotfile (`.gitignore`), alone or after a directory.
 */
const PATH_NAME = new RegExp(
  `[\\w@./-]*[\\w]\\.[A-Za-z][A-Za-z0-9]*|(?<![\\w.])(?:[\\w@./-]*/)?(?:${EXTENSIONLESS}|\\.[A-Za-z][\\w-]*(?:\\.[\\w-]+)*)(?![\\w-])`,
  'gu',
)
export const MAX_MENTIONS = 50

/** The file paths a text names, without a leading `./`, at most `MAX_MENTIONS`, in order. */
export function pathMentions(text: string): string[] {
  const found = new Set<string>()
  for (const match of text.matchAll(PATH_NAME)) {
    found.add(match[0].replace(/^(?:\.\/)+/u, ''))
    if (found.size >= MAX_MENTIONS) break
  }
  return [...found]
}

/** The prompt section that lists the files changed since the reviewed commit; nothing when the head did not move. */
export function sinceFilesBlock(files: readonly string[] | undefined): string[] {
  if (files === undefined) return []
  return [
    '## Files changed since the reviewed commit (capped, so it may omit some)',
    '```json',
    JSON.stringify(files, null, 2),
    '```',
  ]
}
