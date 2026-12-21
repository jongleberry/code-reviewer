/**
 * The error `runGh` rejects with when `gh` exits 1, as Node's `execFile` builds it: the message
 * repeats the command, every argument included, and then stderr.
 */
export function execError(args: readonly string[], stderr: string): Error {
  const cmd = ['gh', ...args].join(' ')
  return Object.assign(new Error(`Command failed: ${cmd}\n${stderr}`), {
    code: 1,
    killed: false,
    signal: null,
    cmd,
    stdout: '',
    stderr,
  })
}
