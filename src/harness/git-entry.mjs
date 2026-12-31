import { runGitRead } from './git-read.mts'
// A reader such as `head` may close the pipe early. That is not an error of the read.
process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') throw error
})
const result = runGitRead(new URL('./checkout', import.meta.url), process.argv.slice(2))
if (result.error) throw result.error
process.exitCode = result.status ?? 1
