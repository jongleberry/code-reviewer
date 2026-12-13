import { ReviewError } from './finding.mts'

export class PossibleSecret extends ReviewError {
  constructor() {
    super('Possible secret in outgoing review text. Inspect the review before posting.')
  }
}

const CREDENTIALS = [
  /gh[pousr]_\w{30,}|github_pat_\w{22,}|(?:AKIA|ASIA)[A-Z0-9]{16}/giu,
  /sk-(?:proj-)?[\w-]{20,}|(?:sk|rk)_(?:live|test)_\w{16,}|xox[baprs]-[\w-]{10,}/giu,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\sa-z0-9+/=]+-----END [A-Z0-9 ]*PRIVATE KEY-----/giu,
  // A quoted header may have no footer. Consume only adjacent key data in that case.
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----(?:[ \t]*\r?\n[ \t]*[a-z0-9+/]+={0,2}(?=\r?$)|[ \t]+[a-z0-9+/]{16,}={0,2})*/gimu,
  /(?:api[_-]?key|password|secret|token)["'`]?\s*[:=]\s*["'`]?[\w.+/=-]{12,}/giu,
  /Authorization:\s*["'`]?Bearer\s+["'`]?[\w.+/=-]{12,}/giu,
  // Quoting or a non-letter distinguishes a standalone value from "Bearer authentication".
  /Bearer\s+(?:["'`]|(?=[\w.+/=-]*[0-9+/=_-]))[\w.+/=-]{12,}/giu,
]

/** Shannon entropy in bits per character. Hex commit and description hashes top out at four. */
function randomToken(token: string): boolean {
  const counts = new Map<string, number>()
  for (const char of token) counts.set(char, (counts.get(char) ?? 0) + 1)
  let bits = 0
  for (const count of counts.values()) {
    const p = count / token.length
    bits -= p * Math.log2(p)
  }
  return bits >= 4.5
}

const MASK = '[REDACTED]'

/** Use the same matches for the posting decision and the private inspection copies. */
export function maskSecrets(text: string): string {
  let safe = text
  for (const pattern of CREDENTIALS) safe = safe.replaceAll(pattern, MASK)
  return safe.replaceAll(/[\w+/=-]{32,}/gu, (token) => (randomToken(token) ? MASK : token))
}

export function checkSecrets(text: string): void {
  if (maskSecrets(text) !== text) throw new PossibleSecret()
}
