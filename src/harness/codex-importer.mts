import { accessSync, constants, readFileSync, realpathSync, statSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join } from 'node:path'

// pnpm's global shim needs Node and a package tree. Expose just the installed Linux
// executable instead. Never run the shim outside the sandbox to discover its target.
export function importerBinary(path: string): string | undefined {
  for (const dir of path.split(delimiter)) {
    if (!isAbsolute(dir)) continue
    try {
      const file = realpathSync(join(dir, 'no-mistakes'))
      accessSync(file, constants.X_OK)
      const stat = statSync(file)
      if (!stat.isFile()) continue
      if (stat.size > 65536) return file
      const target =
        /^# cmd-shim-target=(\/.*\/node_modules\/no-mistakes\/bin\/no-mistakes\.js)$/mu.exec(
          readFileSync(file, 'utf8'),
        )?.[1]
      if (!target) return file
      const modules = dirname(dirname(dirname(realpathSync(target))))
      const native = realpathSync(
        join(modules, `no-mistakes-linux-${process.arch}-gnu`, 'bin', 'no-mistakes'),
      )
      accessSync(native, constants.X_OK)
      if (statSync(native).isFile()) return native
    } catch {
      // Optional tool discovery: skip inaccessible PATH entries and broken installs.
      continue
    }
  }
  return undefined
}
