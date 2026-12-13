import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join } from 'node:path'

// pnpm's global shim needs Node and a package tree. Expose just the installed Linux
// executable instead. Never run the shim outside the sandbox to discover its target.
export function importerBinary(path: string): string | undefined {
  for (const dir of path.split(delimiter)) {
    if (!isAbsolute(dir)) continue
    const file = join(dir, 'no-mistakes')
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat?.isFile() || !(stat.mode & 0o111)) continue
    if (stat.size > 65536) return file
    const target =
      /^# cmd-shim-target=(\/.*\/node_modules\/no-mistakes\/bin\/no-mistakes\.js)$/mu.exec(
        readFileSync(file, 'utf8'),
      )?.[1]
    if (!target) return file
    if (!lstatSync(target, { throwIfNoEntry: false })?.isFile()) return undefined
    const modules = dirname(dirname(dirname(realpathSync(target))))
    const native = join(modules, `no-mistakes-linux-${process.arch}-gnu`, 'bin', 'no-mistakes')
    if (!lstatSync(native, { throwIfNoEntry: false })?.isFile()) return undefined
    return realpathSync(native)
  }
  return undefined
}
