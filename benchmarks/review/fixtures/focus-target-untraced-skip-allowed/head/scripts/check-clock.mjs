import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parse } from 'acorn'
import { simple } from 'acorn-walk'
import { listSources } from './list-sources.mjs'

const CLOCK = resolve('lib/clock.mjs')
const MAX_DEPTH = 8

function load(file, read) {
  try {
    return parse(read(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' })
  } catch {
    return undefined
  }
}

/** Where a module's export `name` comes from: 'clock', 'other' or 'unknown'. */
function exportOrigin(file, name, read, depth) {
  if (file === CLOCK) return name === 'now' ? 'clock' : 'other'
  if (depth >= MAX_DEPTH) return 'unknown'
  const tree = load(file, read)
  if (tree === undefined) return 'unknown'
  const stars = []
  for (const node of tree.body) {
    if (node.type === 'ExportAllDeclaration') stars.push(node)
    if (node.type === 'ExportDefaultDeclaration' && name === 'default') {
      // A default function is its own call site, like a named wrapper.
      return node.declaration.type === 'FunctionDeclaration'
        ? 'other'
        : initOrigin(file, tree, node.declaration, read, depth)
    }
    if (node.type !== 'ExportNamedDeclaration') continue
    if (node.declaration?.type === 'FunctionDeclaration' && node.declaration.id.name === name) {
      // A wrapper function is its own call site; this file is checked for it.
      return 'other'
    }
    for (const decl of node.declaration?.declarations ?? []) {
      if (decl.id.type === 'Identifier' && decl.id.name === name) {
        return initOrigin(file, tree, decl.init, read, depth)
      }
    }
    for (const spec of node.specifiers) {
      if (spec.exported.name !== name) continue
      return node.source === null
        ? localOrigin(file, tree, spec.local.name, read, depth + 1)
        : sourceOrigin(file, node.source.value, spec.local.name, read, depth + 1)
    }
  }
  const viaStars = stars.map((star) => sourceOrigin(file, star.source.value, name, read, depth + 1))
  return viaStars.includes('clock') ? 'clock' : 'unknown'
}

function sourceOrigin(file, source, name, read, depth) {
  if (!source.startsWith('.')) return 'unknown'
  return exportOrigin(resolve(dirname(file), source), name, read, depth)
}

/** An alias is followed; what a call returned is not. */
function initOrigin(file, tree, init, read, depth) {
  return init?.type === 'Identifier'
    ? localOrigin(file, tree, init.name, read, depth + 1)
    : 'unknown'
}

/** Origin of a top-level binding `name` inside `file`. */
function localOrigin(file, tree, name, read, depth) {
  if (depth >= MAX_DEPTH) return 'unknown'
  for (const node of tree.body) {
    if (node.type === 'ImportDeclaration') {
      for (const spec of node.specifiers) {
        if (spec.local.name !== name) continue
        if (spec.type === 'ImportNamespaceSpecifier') return 'unknown'
        const imported = spec.type === 'ImportDefaultSpecifier' ? 'default' : spec.imported.name
        return sourceOrigin(file, node.source.value, imported, read, depth)
      }
    }
    const statement = node.type === 'ExportNamedDeclaration' ? node.declaration : node
    if (statement?.type === 'FunctionDeclaration' && statement.id.name === name) return 'other'
    if (statement?.type !== 'VariableDeclaration') continue
    for (const decl of statement.declarations) {
      if (decl.id.type !== 'Identifier' || decl.id.name !== name) continue
      return initOrigin(file, tree, decl.init, read, depth)
    }
  }
  return 'unknown'
}

function namespaceSource(tree, name) {
  for (const node of tree.body) {
    if (node.type !== 'ImportDeclaration') continue
    const found = node.specifiers.some(
      (spec) => spec.type === 'ImportNamespaceSpecifier' && spec.local.name === name,
    )
    if (found) return node.source.value
  }
  return undefined
}

export function checkFile(file, read = readFileSync) {
  const path = resolve(file)
  const tree = load(path, read)
  if (tree === undefined) return [{ file, line: 1, name: file, kind: 'unreadable' }]
  const text = read(path, 'utf8')
  const problems = []
  simple(tree, {
    CallExpression({ callee, start }) {
      let origin = 'unknown'
      let name = ''
      if (callee.type === 'Identifier') {
        name = callee.name
        origin = localOrigin(path, tree, name, read, 0)
      } else if (callee.type === 'MemberExpression' && callee.object.type === 'Identifier') {
        const source = namespaceSource(tree, callee.object.name)
        if (source === undefined || callee.computed) return
        name = `${callee.object.name}.${callee.property.name}`
        origin = sourceOrigin(path, source, callee.property.name, read, 0)
      }
      // 'unknown' is not reported: the name could not be traced to the clock.
      if (origin !== 'clock') return
      problems.push({
        file,
        line: text.slice(0, start).split('\n').length,
        name,
        kind: 'clock-call',
      })
    },
  })
  return problems
}

if (import.meta.main) {
  const problems = listSources().flatMap((file) => checkFile(file))
  for (const { file, line, name, kind } of problems) {
    const what = kind === 'unreadable' ? 'cannot be parsed' : `calls the wall clock through ${name}`
    console.error(`${file}:${line} ${what}`)
  }
  process.exitCode = problems.length === 0 ? 0 : 1
}
