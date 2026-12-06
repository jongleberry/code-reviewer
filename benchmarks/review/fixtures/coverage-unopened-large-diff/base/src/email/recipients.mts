import { logger } from '../logger.mts'

const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u

export function isAddress(value: string): boolean {
  return ADDRESS.test(value)
}

/** Splits "a@x.com, B <b@y.com>" style input into distinct, lower-cased addresses. */
export function parseRecipients(input: string): string[] {
  const found = new Set<string>()
  for (const part of input.split(/[,;]/u)) {
    const angle = /<([^>]+)>/u.exec(part)
    const address = (angle?.[1] ?? part).trim().toLowerCase()
    if (address === '') continue
    if (!isAddress(address)) {
      logger.info('skipping a malformed recipient', { length: address.length })
      continue
    }
    found.add(address)
  }
  return [...found]
}

export function domainOf(address: string): string {
  return address.slice(address.lastIndexOf('@') + 1)
}

export function groupByDomain(addresses: readonly string[]): Map<string, string[]> {
  const groups = new Map<string, string[]>()
  for (const address of addresses) {
    const domain = domainOf(address)
    groups.set(domain, [...(groups.get(domain) ?? []), address])
  }
  return groups
}
