import { parseArgs } from './args.mts'
import { renderTable } from './format.mts'
import { loadItems } from './load.mts'

export function run(argv: string[], path: string, write: (text: string) => void): void {
  const options = parseArgs(argv)
  const items = loadItems(path).filter((item) => item.name.includes(options.filter ?? ''))
  write(options.json ? JSON.stringify(items) : renderTable(items))
}
