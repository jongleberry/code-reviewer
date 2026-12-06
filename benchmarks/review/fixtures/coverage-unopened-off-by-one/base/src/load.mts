import { readFileSync } from 'node:fs'

import type { Item } from './types.mts'

export function loadItems(path: string): Item[] {
  return JSON.parse(readFileSync(path, 'utf8')) as Item[]
}
