import { EMPTY } from './messages.mts'
import type { Item } from './types.mts'

export function renderTable(items: Item[]): string {
  if (items.length === 0) return EMPTY
  const width = Math.max(...items.map((item) => item.name.length))
  return items.map((item) => `${item.id}  ${item.name.padEnd(width)}  ${item.qty}`).join('\n')
}
