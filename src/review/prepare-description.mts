import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const FILE = 'description.md'

function generated(body: string): string {
  const digest = createHash('sha256').update(body).digest('hex')
  return `<!-- code-reviewer: untrusted PR description sha256=${digest} -->\n${body}`
}

/** Keep unrelated files and any edits made since the previous preparation. */
export function prepareDescription(
  out: string,
  body: string,
  excerpt: string,
): { body: string; file?: string } {
  const path = join(out, FILE)
  const existing = lstatSync(path, { throwIfNoEntry: false })
  if (existing !== undefined) {
    if (!existing.isFile()) return { body }
    const text = readFileSync(path, 'utf8')
    if (text !== generated(text.slice(text.indexOf('\n') + 1))) return { body }
    rmSync(path)
  }
  if (body === excerpt) return { body }
  writeFileSync(path, generated(body), { flag: 'wx' })
  return { body: excerpt, file: FILE }
}
