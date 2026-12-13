import { parse } from '../../../vendor/parser.mjs'

import type { RuleReader } from './reader.mts'

type Node = {
  loc: { start: { line: number } }
  type: string
  expression?: Node
  source?: Node
  callee?: Node
  arguments?: Node[]
  name?: string
  value?: string
}

function literal(node: Node) {
  switch (node.type) {
    case 'ImportDeclaration':
    case 'ExportNamedDeclaration':
    case 'ExportAllDeclaration':
    case 'ImportExpression':
      return node.source
    case 'TSExternalModuleReference':
      return node.expression
    case 'CallExpression':
      if (node.callee?.type === 'Identifier' && node.callee.name === 'require')
        return node.arguments?.[0]
  }
  return undefined
}

function moduleSpecifiers(path: string, source: string, visible?: Set<number>): string[] {
  const pending: unknown[] = []
  try {
    pending.push(
      parse(source, {
        sourceType: 'unambiguous',
        errorRecovery: true,
        createImportExpressions: true,
        plugins: path.endsWith('x') ? ['typescript', 'jsx'] : ['typescript'],
      }).program,
    )
  } catch {
    return []
  }
  const names: string[] = []
  while (pending.length) {
    const value = pending.pop()
    if (!value || typeof value !== 'object') continue
    if ('type' in value) {
      const specifier = literal(value as Node)
      if (
        specifier?.type === 'StringLiteral' &&
        (!visible || visible.has(specifier.loc.start.line))
      )
        names.push(specifier.value as string)
    }
    for (const child of Object.values(value)) pending.push(child)
  }
  return names
}

export const FILE_HEADER = /^diff --git (?:"a\/.*"|a\/.*) (?:"b\/(.*)"|b\/(.*))$/u

type Hunk = { base: number; head: number; lines: string[] }

// Parse complete files when available so a hunk boundary inside a comment or declaration
// doesn't change its meaning. Only literals visible in the patch count.
async function imports(
  path: string,
  hunks: Hunk[],
  side: 'base' | 'head',
  read?: RuleReader['read'],
) {
  const skip = side === 'head' ? '-' : '+'
  const visible = new Set<number>()
  const fragments = hunks.map((hunk) => {
    let line = hunk[side]
    return hunk.lines
      .filter((text) => !text.startsWith(skip))
      .map((text) => {
        if (line) visible.add(line++)
        return text.slice(1)
      })
      .join('\n')
  })
  const source = visible.size && (await read?.(path).catch(() => undefined))
  return source
    ? moduleSpecifiers(path, source, visible)
    : fragments.flatMap((fragment) => moduleSpecifiers(path, fragment))
}

export function references(
  diff: string,
  readHead: RuleReader['read'],
  readBase?: RuleReader['read'],
) {
  const lines: { path: string; text: string }[] = []
  const files = new Map<string, Hunk[]>()
  let path = ''
  let hunk: Hunk = { base: 0, head: 0, lines: [] }
  for (const text of diff.split('\n')) {
    const header = FILE_HEADER.exec(text)
    const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)/u.exec(text)
    if (header || range) {
      if (header) path = (header[1] ?? header[2]) as string
      hunk = { base: Number(range?.[1] ?? 0), head: Number(range?.[2] ?? 0), lines: [] }
    } else if (/^[-+ ]/u.test(text) && !text.startsWith('+++') && !text.startsWith('---')) {
      lines.push({ path, text })
      if (!/\.[cm]?[jt]sx?$/u.test(path)) continue
      if (!hunk.lines.length) {
        const hunks = files.get(path) ?? []
        hunks.push(hunk)
        files.set(path, hunks)
      }
      hunk.lines.push(text)
    }
  }
  // Only read files mentioning a candidate, and parse each side at most once.
  const cache = new Map<string, string[]>()
  async function imported(name: string, spec: RegExp) {
    for (const [file, hunks] of files) {
      if (!hunks.some((part) => part.lines.some((line) => spec.test(line)))) continue
      let names = cache.get(file)
      if (!names) {
        const [head, base] = await Promise.all([
          imports(file, hunks, 'head', readHead),
          imports(file, hunks, 'base', readBase),
        ])
        names = [...head, ...base]
        cache.set(file, names)
      }
      if (names.some((value) => value === name || value.startsWith(name + '/'))) return file
    }
    return undefined
  }
  return { lines, imported }
}
