import { parseArgs } from './args.mts'
import { renderTable } from './format.mts'
import { loadItems } from './load.mts'
import { paginate } from './paginate.mts'

export function run(argv: string[], path: string, write: (text: string) => void): void {
  const options = parseArgs(argv)
  const items = loadItems(path).filter((item) => item.name.includes(options.filter ?? ''))
  const page = paginate(items, { page: options.page, pageSize: options.pageSize })
  write(options.json ? JSON.stringify(page) : renderTable(page))
}
