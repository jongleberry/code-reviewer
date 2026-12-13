import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

export function analysisShim(path: string[], cwd: string): string | undefined {
  for (const dir of path) {
    const file = resolve(cwd, dir, 'no-mistakes')
    try {
      accessSync(file, constants.X_OK)
      if (statSync(file).isFile()) return file
    } catch {
      // Shell lookup continues past inaccessible entries.
    }
  }
  return undefined
}

// Standalone Linux installs need only the executable. The sandbox version
// probe still has to succeed before this grant reaches a review.
function isElf(file: string): boolean {
  const fd = openSync(file, 'r')
  try {
    const magic = Buffer.alloc(4)
    readSync(fd, magic)
    return magic.toString('hex') === '7f454c46'
  } finally {
    closeSync(fd)
  }
}

export function reviewerTool(shim: string): { launcher: string; files: string[] } {
  const unsupported = { launcher: shim, files: [] }
  const real = realpathSync(shim)
  // npm links prefix/bin/no-mistakes into its own package. Dependencies live
  // under that package, so never grant the shared lib/node_modules directory.
  const prefix = dirname(dirname(shim))
  const npm = join(prefix, 'lib/node_modules/no-mistakes')
  if (shim === join(prefix, 'bin/no-mistakes') && real === join(npm, 'bin/no-mistakes.js'))
    return { launcher: real, files: [npm] }
  if (isElf(real)) return { launcher: real, files: [real] }
  // pnpm records the absolute entry point at the end of its shell shim.
  // Only accept the per-package global layout, never a shared global directory.
  const stat = lstatSync(real)
  if (stat.size > 65536) return unsupported
  const home = dirname(dirname(real))
  const target = readFileSync(real, 'utf8').match(/^# cmd-shim-target=(.+)$/mu)?.[1]
  if (!target || !existsSync(target)) return unsupported
  const install = resolve(target, '../../../..')
  if (
    target !== join(install, 'node_modules/no-mistakes/bin/no-mistakes.js') ||
    dirname(install) !== join(home, 'global/v11') ||
    !/^[a-f0-9]{64}$/u.test(basename(install)) ||
    dirname(realpathSync(install)) !== dirname(install)
  )
    return unsupported
  // Mounting the target under the install as well breaks bubblewrap when
  // node_modules/no-mistakes is a relative symlink into the virtual store.
  const entry = realpathSync(target)
  const pkg = dirname(dirname(entry))
  const store = join(home, 'store/v11/links') + '/'
  if (entry !== target && (!pkg.startsWith(store) || basename(pkg) !== 'no-mistakes'))
    return unsupported
  const files = [shim, real, install, entry, pkg]
  // pnpm links the platform binary beside the JS package.
  const modules = dirname(pkg)
  for (const name of readdirSync(modules)) {
    if (!name.startsWith('no-mistakes-' + process.platform + '-' + process.arch)) continue
    const native = join(modules, name)
    if (!existsSync(native)) continue
    const resolved = realpathSync(native)
    if (resolved.startsWith(store) && basename(resolved) === name) files.push(native, resolved)
  }
  return { launcher: shim, files }
}
