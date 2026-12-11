// Writes reports/complexity.json: for every source file under src/, the cyclomatic complexity of
// each function it declares. A file with no functions (re-exports, constants) gets an empty list.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'acorn'
import { simple } from 'acorn-walk'

const BRANCHES = [
  'IfStatement',
  'ConditionalExpression',
  'ForStatement',
  'ForOfStatement',
  'ForInStatement',
  'WhileStatement',
  'DoWhileStatement',
  'CatchClause',
  'SwitchCase',
  'LogicalExpression',
]

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* sources(path)
    else if (path.endsWith('.mjs')) yield path
  }
}

function complexityOf(fn) {
  let count = 1
  const visitors = Object.fromEntries(BRANCHES.map((type) => [type, () => (count += 1)]))
  simple(fn.body, visitors)
  return count
}

const files = {}
for (const path of sources('src')) {
  files[path] = []
  const source = readFileSync(path, 'utf8')
  const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
  const record = (node, name) => {
    files[path].push({ name, line: node.loc.start.line, complexity: complexityOf(node) })
  }
  simple(ast, {
    FunctionDeclaration: (node) => record(node, node.id?.name ?? '<anonymous>'),
    FunctionExpression: (node) => record(node, node.id?.name ?? '<anonymous>'),
    ArrowFunctionExpression: (node) => record(node, '<arrow>'),
  })
}

mkdirSync('reports', { recursive: true })
writeFileSync('reports/complexity.json', `${JSON.stringify({ files }, null, 2)}\n`)
