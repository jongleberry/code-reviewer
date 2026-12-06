import { logger } from '../logger.mts'

export type Coupon = {
  code: string
  percentOff?: number
  centsOff?: number
  expiresAt: number
  maxUses: number
  used: number
}

export type CouponResult = { ok: true; discountCents: number } | { ok: false; reason: string }

export function applyCoupon(
  coupon: Coupon | undefined,
  subtotalCents: number,
  now: number,
): CouponResult {
  if (coupon === undefined) return { ok: false, reason: 'unknown code' }
  if (coupon.expiresAt <= now) return { ok: false, reason: 'expired' }
  if (coupon.used >= coupon.maxUses) {
    logger.info('coupon exhausted', { code: coupon.code })
    return { ok: false, reason: 'used up' }
  }
  const percent =
    coupon.percentOff === undefined ? 0 : Math.floor((subtotalCents * coupon.percentOff) / 100)
  const discountCents = Math.min(subtotalCents, percent + (coupon.centsOff ?? 0))
  return { ok: true, discountCents }
}

export function redeem(coupon: Coupon): Coupon {
  logger.debug('coupon redeemed', { code: coupon.code, used: coupon.used + 1 })
  return { ...coupon, used: coupon.used + 1 }
}

export function normalizeCode(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/gu, '')
}
