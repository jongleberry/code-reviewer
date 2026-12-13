import { parse, parseLoose } from '../../../vendor/parser.mjs'

import { unquoteGitPath } from '../sql-scan.mts'
import type { RuleReader } from './reader.mts'

type Node = {
  loc: { start: { line: number } }
  type: string
  expression?: Node
  source?: Node
  callee?: Node
  argument?: Node
  arguments?: Node[]
  name?: string
  value?: unknown
}

const TYPE_WRAPPERS = new Set([
  'TSAsExpression',
  'TSTypeAssertion',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TypeCastExpression',
])

function unwrap(node: Node | undefined) {
  while (node && TYPE_WRAPPERS.has(node.type)) node = node.expression
  return node
}

function literal(node: Node) {
  switch (node.type) {
    case 'ImportDeclaration':
    case 'ExportNamedDeclaration':
    case 'ExportAllDeclaration':
    case 'ImportExpression':
      return node.source
    case 'TSImportType':
      return node.argument
    case 'TSExternalModuleReference':
      return node.expression
    case 'OptionalCallExpression':
    case 'CallExpression': {
      const callee = unwrap(node.callee)
      if (callee?.type === 'Identifier' && callee.name === 'require') return node.arguments?.[0]
    }
  }
  return undefined
}

// Prefer Babel's typed syntax. For incomplete hunks and unsupported dialects,
// Acorn's recovering parser still supplies module nodes and source locations.
function program(path: string, source: string) {
  const options = {
    sourceType: 'unambiguous',
    errorRecovery: true,
    createImportExpressions: true,
  } as const
  try {
    return parse(source, {
      ...options,
      plugins: path.endsWith('ts')
        ? ['typescript', 'decorators-legacy', 'decoratorAutoAccessors']
        : ['typescript', 'jsx', 'decorators-legacy', 'decoratorAutoAccessors'],
    }).program
  } catch {
    // Flow and TypeScript are mutually exclusive Babel plugins.
  }
  try {
    return parse(source, {
      ...options,
      plugins: ['flow', 'jsx', 'decorators-legacy', 'decoratorAutoAccessors'],
    }).program
  } catch {
    // A patch fragment need not be a complete program in either dialect.
  }
  try {
    return parseLoose(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
  } catch {
    // Deeply nested input can exhaust even the recovering parser's stack.
    return undefined
  }
}

function moduleSpecifiers(path: string, source: string, visible?: Set<number>) {
  const tree = program(path, source)
  if (!tree) return undefined
  const pending: unknown[] = [tree]
  const names: string[] = []
  while (pending.length) {
    const value = pending.pop()
    if (!value || typeof value !== 'object') continue
    if ('type' in value) {
      const specifier = unwrap(literal(value as Node))
      if (
        (specifier?.type === 'StringLiteral' || specifier?.type === 'Literal') &&
        typeof specifier.value === 'string' &&
        (!visible || visible.has(specifier.loc.start.line))
      )
        names.push(specifier.value)
    }
    for (const child of Object.values(value)) pending.push(child)
  }
  return names
}

export function fileHeader(text: string) {
  const match = /^diff --git (?:"a\/(.*)"|a\/(.*)) (?:"b\/(.*)"|b\/(.*))$/u.exec(text)
  if (!match) return undefined
  return {
    base: unquoteGitPath((match[1] ?? match[2]) as string),
    head: unquoteGitPath((match[3] ?? match[4]) as string),
  }
}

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
  if (source) {
    const names = moduleSpecifiers(path, source, visible)
    if (names) return names
  }
  return fragments.flatMap((fragment) => moduleSpecifiers(path, fragment) ?? [])
}

export function references(
  diff: string,
  readHead: RuleReader['read'],
  readBase?: RuleReader['read'],
) {
  const lines: { path: string; text: string }[] = []
  const files = new Map<string, { base: string; hunks: Hunk[] }>()
  let path = ''
  let basePath = ''
  let hunk: Hunk = { base: 0, head: 0, lines: [] }
  for (const text of diff.split('\n')) {
    const header = fileHeader(text)
    const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)/u.exec(text)
    if (header || range) {
      if (header) {
        path = header.head
        basePath = header.base
      }
      hunk = { base: Number(range?.[1] ?? 0), head: Number(range?.[2] ?? 0), lines: [] }
    } else if (/^[-+ ]/u.test(text) && !text.startsWith('+++') && !text.startsWith('---')) {
      lines.push({ path, text })
      if (!/\.[cm]?[jt]sx?$/u.test(path)) continue
      if (!hunk.lines.length) {
        const file = files.get(path) ?? { base: basePath, hunks: [] }
        file.hunks.push(hunk)
        files.set(path, file)
      }
      hunk.lines.push(text)
    }
  }
  // Only read files mentioning a candidate, and parse each side at most once.
  const cache = new Map<string, string[]>()
  async function imported(name: string, spec: RegExp) {
    for (const [file, { base: oldPath, hunks }] of files) {
      if (!hunks.some((part) => part.lines.some((line) => spec.test(line)))) continue
      let names = cache.get(file)
      if (!names) {
        const [head, base] = await Promise.all([
          imports(file, hunks, 'head', readHead),
          imports(oldPath, hunks, 'base', readBase),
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
