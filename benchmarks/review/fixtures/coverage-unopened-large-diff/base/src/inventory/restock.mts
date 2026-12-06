import { logger } from '../logger.mts'

export type Level = {
  sku: string
  onHand: number
  reorderAt: number
  reorderQty: number
  leadDays: number
}

export type Order = { sku: string; quantity: number; arriveBy: Date }

export function needsRestock(level: Level, incoming = 0): boolean {
  return level.onHand + incoming <= level.reorderAt
}

export function planOrders(
  levels: readonly Level[],
  incoming: ReadonlyMap<string, number>,
  today: Date,
): Order[] {
  const orders: Order[] = []
  for (const level of levels) {
    if (!needsRestock(level, incoming.get(level.sku) ?? 0)) continue
    const arriveBy = new Date(today)
    arriveBy.setUTCDate(arriveBy.getUTCDate() + level.leadDays)
    orders.push({ sku: level.sku, quantity: level.reorderQty, arriveBy })
  }
  logger.info('restock planned', { orders: orders.length, checked: levels.length })
  return orders
}

export function daysOfCover(onHand: number, dailyDemand: number): number {
  return dailyDemand <= 0 ? Number.POSITIVE_INFINITY : Math.floor(onHand / dailyDemand)
}

export function sortByUrgency(levels: readonly Level[]): Level[] {
  return [...levels].sort((a, b) => a.onHand - a.reorderAt - (b.onHand - b.reorderAt))
}
