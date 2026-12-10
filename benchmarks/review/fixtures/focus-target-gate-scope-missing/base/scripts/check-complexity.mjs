// Fails when a changed file in scope has a function over the limit, or has no complexity data.
// Usage: node scripts/check-complexity.mjs <changed file>...
import { readFileSync } from 'node:fs'

const config = JSON.parse(readFileSync('complexity.config.json', 'utf8'))
const report = JSON.parse(readFileSync('reports/complexity.json', 'utf8'))

const toRegExp = (glob) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\//g, '\0')
      .replace(/\*/g, '[^/]*')
      .replace(/\0/g, '(?:.*/)?')}$`,
  )
const include = config.include.map(toRegExp)
const exclude = config.exclude.map(toRegExp)
const inScope = (path) =>
  include.some((re) => re.test(path)) && !exclude.some((re) => re.test(path))

const failures = []
for (const path of process.argv.slice(2).filter(inScope)) {
  const functions = report.files[path]
  if (functions === undefined) {
    failures.push(`${path}: no complexity data for this file; run complexity:measure`)
    continue
  }
  for (const fn of functions) {
    if (fn.complexity > config.limit) {
      failures.push(
        `${path}:${fn.line} ${fn.name} has complexity ${fn.complexity} (limit ${config.limit})`,
      )
    }
  }
}

for (const failure of failures) console.error(failure)
process.exit(failures.length === 0 ? 0 : 1)
