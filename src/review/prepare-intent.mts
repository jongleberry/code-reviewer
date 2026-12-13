import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { ClosingIssue, PrConversation } from './context-query.mts'
import { issueExcerpt } from './context.mts'

type Text = { body: string; file?: string }
export type PreparedIntent = Text & { issues: (ClosingIssue & Text)[] }

function generated(file: string, body: string): string {
  const digest = createHash('sha256').update(body).digest('hex')
  const label = file === 'description.md' ? 'PR description' : 'closing issue'
  return `<!-- code-reviewer: untrusted ${label} sha256=${digest} -->\n${body}`
}

export function isIntentFile(file: string): boolean {
  return file === 'description.md' || /^issue-\d+(?:-\d+)?\.md$/u.test(file)
}

/** A closing issue can disappear between runs. Keep unrelated files and local edits. */
function clearGenerated(out: string): void {
  for (const entry of readdirSync(out, { withFileTypes: true })) {
    const file = entry.name
    if (!isIntentFile(file)) continue
    if (entry.isFile()) {
      const path = join(out, file)
      const text = readFileSync(path, 'utf8')
      if (text === generated(file, text.slice(text.indexOf('\n') + 1))) {
        rmSync(path)
      }
    }
  }
}

export function prepareIntent(
  out: string,
  pull: PrConversation,
  descriptionExcerpt: string,
  written: string[],
): PreparedIntent {
  clearGenerated(out)
  function stage(file: string, body: string, excerpt: string): Text {
    if (body === excerpt) return { body }
    try {
      writeFileSync(join(out, file), generated(file, body), { flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return { body }
      throw error
    }
    written.push(file)
    return { body: excerpt, file }
  }

  const description = stage('description.md', pull.body, descriptionExcerpt)
  // Closing issues in different repositories can have the same number.
  const counts = new Map<number, number>()
  const issues = pull.closingIssuesReferences.nodes.map(({ number, title, body }) => {
    const count = (counts.get(number) ?? 0) + 1
    counts.set(number, count)
    const file = count === 1 ? `issue-${number}.md` : `issue-${number}-${count}.md`
    return { number, title, ...stage(file, body, issueExcerpt(body)) }
  })
  return { ...description, issues }
}
