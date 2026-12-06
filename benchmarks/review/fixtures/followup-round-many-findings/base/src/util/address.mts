/** The form of an address used to compare two of them: no surrounding space, lower case. */
export function normalizeAddress(address: string): string {
  return address.trim().toLowerCase()
}
