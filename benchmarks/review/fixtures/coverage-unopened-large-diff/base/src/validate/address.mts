import { logger } from '../logger.mts'

export type Address = {
  name: string
  line1: string
  line2?: string
  city: string
  region?: string
  postcode: string
  country: string
}

export type Problem = { field: keyof Address; message: string }

export function validateAddress(address: Address): Problem[] {
  const problems: Problem[] = []
  const need = (field: keyof Address, label: string) => {
    const value = address[field]
    if (typeof value !== 'string' || value.trim() === '')
      problems.push({ field, message: `${label} is required` })
  }
  need('name', 'name')
  need('line1', 'street address')
  need('city', 'city')
  need('postcode', 'postcode')
  if (!/^[A-Za-z]{2}$/u.test(address.country))
    problems.push({ field: 'country', message: 'use a two-letter country code' })
  if (address.line1.length > 120)
    problems.push({ field: 'line1', message: 'street address is too long' })
  if (problems.length > 0)
    logger.debug('address rejected', { fields: problems.map((problem) => problem.field) })
  return problems
}

export function formatAddress(address: Address): string {
  return [
    address.name,
    address.line1,
    address.line2,
    `${address.city}${address.region ? `, ${address.region}` : ''} ${address.postcode}`,
    address.country.toUpperCase(),
  ]
    .filter((part) => part !== undefined && part !== '')
    .join('\n')
}

export function sameAddress(a: Address, b: Address): boolean {
  const key = (address: Address) => formatAddress(address).toLowerCase().replace(/\s+/gu, ' ')
  return key(a) === key(b)
}
