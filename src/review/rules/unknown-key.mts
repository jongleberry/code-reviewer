/** The phrase every config parser uses for a key it does not know; the stale-build hint matches it. */
export const UNKNOWN_KEY = 'unknown key'

/** The problem text for one unknown key in `where`. */
export function unknownKeyProblem(where: string, key: string): string {
  return `${where}: ${UNKNOWN_KEY} "${key}" ignored`
}
