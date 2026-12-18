import { once } from 'node:events'
import { createServer } from 'node:net'
import { checkoutMetadata } from './git-step.mts'
import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, relative, resolve } from 'node:path'

import type { Exec } from '../review/benchmark/exec.mts'
import { analysisShim, reviewerTool, stepTools } from './codex-tool.mts'
import type { HarnessRun } from './types.mts'

// Keep private metadata out of the shell even when a run input overlaps it.
function checkInputs(cwd: string, inputs: string[]): void {
  const metadata = checkoutMetadata(cwd)
  if (!metadata) return
  const { dir, common } = metadata
  for (const input of inputs) {
    const root = realpathSync(input)
    for (const path of [dir, common]) {
      if (path === root || path.startsWith(join(root, '/')) || root.startsWith(join(path, '/'))) {
        throw new Error('Codex input directory overlaps private Git metadata')
      }
    }
  }
}

// A missing socket or a broken client proves nothing. Accept only a permission denial.
export async function isolationProbe(profile: string[], schema: string) {
  const check = 'test -r . && ! test -w . && ! test -r "$1" && ! test -r .git/config'
  const shell = [...profile, 'sandbox', '--', '/bin/sh', '-c']
  if (!profile.includes('permissions.reviewer.network.enabled=true')) {
    return { args: [...shell, check, 'probe', schema], [Symbol.asyncDispose]: async () => {} }
  }
  const path = join(dirname(schema), 'probe.sock')
  const server = createServer((socket) => socket.destroy())
  server.listen(path)
  await once(server, 'listening')
  const client = [
    "require('node:net').connect(process.argv[1])",
    ".on('connect', () => process.exit(2))",
    ".on('error', e => process.exit(['EPERM', 'EACCES'].includes(e.code) ? 0 : 1))",
  ].join('')
  const args = [
    ...shell,
    check + ' && exec "$2" -e "$3" "$4"',
    'probe',
    schema,
    process.execPath,
    client,
    path,
  ]
  return { args, [Symbol.asyncDispose]: () => server[Symbol.asyncDispose]() }
}

/** Codex translates the same named profile to bubblewrap on Linux and Seatbelt on macOS. */
type View = Pick<HarnessRun, 'cwd' | 'addDirs' | 'env' | 'timeoutMs'> &
  Partial<Pick<HarnessRun, 'can'>>

function profileRoots(request: View, path: string[]): Set<string> {
  const cwd = resolve(request.cwd ?? process.cwd())
  const codex = path.map((dir) => join(dir, 'codex')).find(existsSync)
  const installs = miseInstalls()
  const inputs = (request.addDirs ?? []).map((dir) => resolve(dir))
  checkInputs(cwd, inputs)
  return new Set([
    ':minimal',
    ...inputs,
    cwd,
    process.execPath,
    ...(codex ? [realpathSync(codex)] : []),
    ...path.flatMap((dir) => {
      const active = resolve(dir)
      if (!active.startsWith(installs + '/') || !existsSync(active)) return []
      const [tool, version] = active.slice(installs.length + 1).split('/')
      if (!tool || !version) return []
      const root = join(installs, tool, version)
      return [root, realpathSync(root)]
    }),
  ])
}

function miseInstalls(): string {
  return join(process.env.MISE_DATA_DIR ?? join(homedir(), '.local/share/mise'), 'installs')
}

function searchPath(request: View): string[] {
  return (request.env?.PATH ?? process.env.PATH ?? '').split(delimiter)
}

export function readProfile(request: View & { cwd: string }): string[] {
  return permissions(resolve(request.cwd), profileRoots(request, searchPath(request)))
}

// Keep the mandatory isolation probe on the final profile, even after a tool failure.
export async function reviewProfile(
  request: View,
  exec: Exec,
  scratch: string[] = [],
  tools: string[] = [],
  network = false,
): Promise<{ profile: string[]; launcher?: string }> {
  const cwd = resolve(request.cwd ?? process.cwd())
  const path = searchPath(request)
  const roots = profileRoots(request, path)
  for (const tool of tools) roots.add(tool)
  let launcher: string | undefined
  if (existsSync(join(cwd, '.git'))) {
    for (const name of stepTools(request.can?.shell ?? [])) {
      const shim = analysisShim(name, path, cwd)
      if (!shim) {
        process.emitWarning(`Codex could not find ${name} on PATH. Continuing with text search.`)
        continue
      }
      try {
        const tool = reviewerTool(shim)
        if (!tool.files.length && !shim.startsWith(miseInstalls() + '/')) {
          process.emitWarning(`Unsupported ${name} installation. Continuing with text search.`)
          continue
        }
        const candidate = permissions(cwd, new Set([...roots, ...tool.files]), scratch)
        await exec('codex', [...candidate, 'sandbox', '--', tool.launcher, '--version'], {
          cwd,
          ...(request.env && { env: request.env }),
          timeoutMs: Math.min(10000, request.timeoutMs ?? 10000),
        })
        for (const file of tool.files) roots.add(file)
        if (name === 'no-mistakes') launcher = tool.launcher
      } catch {
        process.emitWarning(`Codex could not run ${name}. Continuing with text search.`)
      }
    }
  }
  return { profile: permissions(cwd, roots, scratch, network), ...(launcher && { launcher }) }
}

// Deny only the Git metadata inside the checkout's read root. With Codex 0.177.4 on Linux, any
// "none" entry keeps an allow-rule command in the sandbox, so the Git launcher cannot run (#706).
// A linked worktree or a separate Git directory keeps its metadata outside every read root.
function exposedMetadata(cwd: string): string[] {
  const metadata = checkoutMetadata(cwd)
  if (!metadata) return []
  const real = realpathSync(cwd)
  return [...new Set([metadata.dir, metadata.common])]
    .filter((path) => path.startsWith(join(real, '/')))
    .map((path) => join(cwd, relative(real, path)))
}

function permissions(
  cwd: string,
  roots: Set<string>,
  scratch: string[] = [],
  network = false,
): string[] {
  const entries = [...roots].map((root) => JSON.stringify(root) + '="read"')
  for (const path of exposedMetadata(cwd)) entries.push(JSON.stringify(path) + '="none"')
  for (const dir of scratch) entries.push(JSON.stringify(dir) + '="write"')
  return [
    '-c',
    'default_permissions="reviewer"',
    '-c',
    `permissions.reviewer.filesystem={${entries.join(',')}}`,
    '-c',
    `permissions.reviewer.network.enabled=${network}`,
    '-c',
    'approval_policy="never"',
  ]
}
