import { DEFAULT_PAGE_SIZE } from './config.mts'
import type { Options } from './types.mts'

export function parseArgs(argv: string[]): Options {
  const options: Options = { json: false, page: 1, pageSize: DEFAULT_PAGE_SIZE }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--json') options.json = true
    else if (arg === '--filter') options.filter = argv[(i += 1)]
    else if (arg === '--page') options.page = Number(argv[(i += 1)])
    else if (arg === '--page-size') options.pageSize = Number(argv[(i += 1)])
  }
  return options
}
