// Packs the package and uses `@jongleberry/code-reviewer/pr` the way another project does: compiled
// JavaScript and types from `node_modules`, where Node does not run TypeScript. The consumer has
// no other package installed, so this also fails when the library starts to need one.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const run = (command: string, args: string[], cwd: string) =>
  execFileSync(command, args, { cwd, stdio: ['ignore', 'inherit', 'inherit'] })

const root = join(import.meta.dirname, '..')
const consumer = mkdtempSync(join(tmpdir(), 'check-package-'))
try {
  const tarball = join(consumer, 'package.tgz')
  run('pnpm', ['--silent', 'pack', '--out', tarball], root)
  const installed = join(consumer, 'node_modules/@jongleberry/code-reviewer')
  mkdirSync(installed, { recursive: true })
  run('tar', ['-xzf', tarball, '-C', installed, '--strip-components=1'], consumer)
  writeFileSync(join(consumer, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(
    join(consumer, 'consumer.ts'),
    `import { classifyPush, getDiff, type PullDiff } from '@jongleberry/code-reviewer/pr'

const gh = async (args: string[]) => args.join(' ')
export const diff: Promise<PullDiff> = getDiff({ repo: 'o/r', pr: 1, gh }).catch((error) => {
  if (!(error instanceof SyntaxError)) throw error
  return { kind: 'full' } as PullDiff
})
export const push: typeof classifyPush = classifyPush
if ((await diff).kind !== 'full') throw new Error('The injected gh runner was not used.')
`,
  )
  const compiler = join(root, 'node_modules/typescript/bin/tsc')
  const options = '--strict --module nodenext --target es2023 --types node --typeRoots'.split(' ')
  const types = join(root, 'node_modules/@types')
  run(process.execPath, [compiler, ...options, types, 'consumer.ts'], consumer)
  run(process.execPath, ['consumer.js'], consumer)
  console.log('The packed library imports and type-checks.')
} finally {
  rmSync(consumer, { recursive: true, force: true })
}
