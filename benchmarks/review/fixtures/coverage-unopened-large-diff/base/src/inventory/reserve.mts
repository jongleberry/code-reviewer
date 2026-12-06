import { logger } from '../logger.mts'

export type Stock = { sku: string; onHand: number; reserved: number }

export const available = (stock: Stock): number => stock.onHand - stock.reserved

export type Reservation = { ok: true; stock: Stock } | { ok: false; short: number }

export function reserve(stock: Stock, quantity: number): Reservation {
  if (!Number.isInteger(quantity) || quantity <= 0)
    throw new RangeError('quantity must be a positive integer')
  const short = quantity - available(stock)
  if (short > 0) {
    logger.info('not enough stock to reserve', { sku: stock.sku, short })
    return { ok: false, short }
  }
  return { ok: true, stock: { ...stock, reserved: stock.reserved + quantity } }
}

export function release(stock: Stock, quantity: number): Stock {
  const reserved = Math.max(0, stock.reserved - quantity)
  if (stock.reserved - quantity < 0)
    logger.warn('released more than was reserved', { sku: stock.sku })
  return { ...stock, reserved }
}

export function ship(stock: Stock, quantity: number): Stock {
  return {
    ...stock,
    onHand: stock.onHand - quantity,
    reserved: Math.max(0, stock.reserved - quantity),
  }
}
