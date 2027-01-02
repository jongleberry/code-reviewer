import { chmod, writeFile } from 'node:fs/promises'

/** Writes a Git hook. Git runs it only when it is executable, except on Windows, which has no such bit. */
export async function writeHook(path: string, script: string): Promise<void> {
  await writeFile(path, script)
  if (process.platform !== 'win32') await chmod(path, 0o755)
}
