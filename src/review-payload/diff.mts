import type { ReviewSide } from './payload.mts'

export type LineKind = 'add' | 'del' | 'context'

export type ReviewFile = {
  filename: string
  previous_filename?: string
  patch?: string
  status?: string
  additions?: number
  deletions?: number
}

export type CommentableIndex = {
  resolvePath(path: string): string | undefined
  hasPatch(path: string): boolean
  has(path: string, side: ReviewSide, line: number): boolean
  kind(path: string, side: ReviewSide, line: number): LineKind | undefined
  /** Which hunk of the file holds the line; GitHub takes a range only inside one hunk. */
  hunk(path: string, side: ReviewSide, line: number): number | undefined
  candidates(path: string, side: ReviewSide): Array<{ line: number; kind: LineKind }>
}

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/u

export type CommentableLine = {
  path: string
  side: ReviewSide
  line: number
  kind: LineKind
  /** Which hunk of the patch holds the line, counted from 1. */
  hunk: number
}

/** Indexes added, deleted, and context lines from a unified diff hunk. */
export function parsePatchCommentable(path: string, patch: string): CommentableLine[] {
  const lines: CommentableLine[] = []
  let oldLine = 0
  let newLine = 0
  let hunk = 0
  for (const raw of patch.split('\n')) {
    const header = HUNK_RE.exec(raw)
    if (header) {
      oldLine = Number(header[1])
      newLine = Number(header[2])
      hunk += 1
      continue
    }
    if (hunk === 0 || raw.length === 0 || raw.startsWith('\\')) continue
    const marker = raw[0]
    if (marker === '-') {
      lines.push({ path, side: 'LEFT', line: oldLine, kind: 'del', hunk })
      oldLine += 1
    } else if (marker === '+') {
      lines.push({ path, side: 'RIGHT', line: newLine, kind: 'add', hunk })
      newLine += 1
    } else {
      lines.push({ path, side: 'LEFT', line: oldLine, kind: 'context', hunk })
      lines.push({ path, side: 'RIGHT', line: newLine, kind: 'context', hunk })
      oldLine += 1
      newLine += 1
    }
  }
  return lines
}

function asReviewFiles(parsed: unknown): ReviewFile[] {
  const items = Array.isArray(parsed) ? parsed : [parsed]
  return items.flatMap((item) => {
    if (item === null || typeof item !== 'object') return []
    // oxlint-disable-next-line no-mistakes/ts-no-const-aliases -- establish a record view after validating the untrusted file entry
    const record = item as Record<string, unknown>
    if (typeof record.filename !== 'string' || record.filename.length === 0) return []
    const file: ReviewFile = { filename: record.filename }
    if (typeof record.previous_filename === 'string')
      file.previous_filename = record.previous_filename
    if (typeof record.patch === 'string') file.patch = record.patch
    if (typeof record.status === 'string') file.status = record.status
    if (typeof record.additions === 'number') file.additions = record.additions
    if (typeof record.deletions === 'number') file.deletions = record.deletions
    return [file]
  })
}

/** Parses one or concatenated paginated JSON responses, dropping malformed file entries. */
export function parseReviewFilesJson(text: string): ReviewFile[] {
  const trimmed = text.trim()
  if (trimmed.length === 0) return []
  try {
    return asReviewFiles(JSON.parse(trimmed) as unknown)
  } catch {
    try {
      const wrapped = `[${trimmed
        .replace(/^\[/u, '')
        .replace(/\]$/u, '')
        .replace(/\]\s*\[/gu, ',')}]`
      return asReviewFiles(JSON.parse(wrapped) as unknown)
    } catch {
      return []
    }
  }
}

function entryKey(path: string, side: ReviewSide, line: number): string {
  return `${path}\0${side}\0${line}`
}

/** Creates a fast path/side/line lookup and retains rename aliases. */
export function indexReviewFiles(files: readonly ReviewFile[]): CommentableIndex {
  const byKey = new Map<string, CommentableLine>()
  const aliases = new Map<string, string>()
  const patched = new Set<string>()
  const known = new Set<string>()
  for (const file of files) {
    known.add(file.filename)
    if (file.previous_filename) aliases.set(file.previous_filename, file.filename)
    if (file.patch === undefined || file.patch.length === 0) continue
    patched.add(file.filename)
    for (const entry of parsePatchCommentable(file.filename, file.patch)) {
      byKey.set(entryKey(entry.path, entry.side, entry.line), entry)
    }
  }
  return {
    resolvePath(path) {
      if (known.has(path)) return path
      return aliases.get(path)
    },
    hasPatch(path) {
      return patched.has(path)
    },
    has(path, side, line) {
      return byKey.has(entryKey(path, side, line))
    },
    kind(path, side, line) {
      return byKey.get(entryKey(path, side, line))?.kind
    },
    hunk(path, side, line) {
      return byKey.get(entryKey(path, side, line))?.hunk
    },
    candidates(path, side) {
      const prefix = `${path}\0${side}\0`
      const found: Array<{ line: number; kind: LineKind }> = []
      for (const [key, { line, kind }] of byKey) {
        if (!key.startsWith(prefix)) continue
        found.push({ line, kind })
      }
      return found
    },
  }
}
