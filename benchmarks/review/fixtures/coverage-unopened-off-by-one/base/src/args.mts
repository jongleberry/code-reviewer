import type { Options } from './types.mts'

export function parseArgs(argv: string[]): Options {
  const options: Options = { json: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--json') options.json = true
    else if (arg === '--filter') options.filter = argv[(i += 1)]
  }
  return options
}
