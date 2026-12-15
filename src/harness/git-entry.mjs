import { runGitRead } from './git-read.mts'
const result = runGitRead(new URL('./checkout', import.meta.url), process.argv.slice(2))
if (result.error) throw result.error
process.exitCode = result.status ?? 1
