const ESCAPE = /\\(?:([0-7]{3})|(.))/gu
const NAMED: Record<string, number> = { t: 9, n: 10, r: 13, a: 7, b: 8, f: 12, v: 11 }

/**
 * Git quotes a path holding a non-ASCII byte, tab, quote or backslash: `caf\303\251.ts`. This
 * decodes the escapes back to the file name; an ordinary path has none and is returned as it is.
 */
export function unquoteGitPath(path: string): string {
  if (!path.includes('\\')) return path
  const bytes: number[] = []
  let last = 0
  for (const match of path.matchAll(ESCAPE)) {
    bytes.push(...Buffer.from(path.slice(last, match.index)))
    const [whole, octal, other] = match
    bytes.push(
      octal === undefined
        ? (NAMED[other as string] ?? (other as string).charCodeAt(0))
        : parseInt(octal, 8),
    )
    last = (match.index as number) + whole.length
  }
  bytes.push(...Buffer.from(path.slice(last)))
  return Buffer.from(bytes).toString('utf8')
}
