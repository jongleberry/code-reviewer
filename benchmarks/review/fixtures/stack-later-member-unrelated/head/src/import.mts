import { parsePrice } from './price.mts'
import { sum } from './sum.mts'

export const importTotal = (cells: string[]): number => sum(cells.map(parsePrice))
