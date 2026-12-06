import { readFileSync } from 'node:fs'

import type { Item } from './types.mts'

export function loadItems(path: string): Item[] {
  const items = JSON.parse(readFileSync(path, 'utf8')) as Item[]
  return items.sort((a, b) => a.id.localeCompare(b.id))
}
