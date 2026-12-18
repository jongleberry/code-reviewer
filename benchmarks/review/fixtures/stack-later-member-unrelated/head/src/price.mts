export function parsePrice(text: string): number {
  return Number.parseFloat(text.replace(/[$,]/gu, ''))
}
