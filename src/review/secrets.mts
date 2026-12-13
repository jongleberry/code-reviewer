import { ReviewError } from './finding.mts'

export class PossibleSecret extends ReviewError {
  constructor() {
    super('Possible secret in outgoing review text. Inspect the review before posting.')
  }
}

const CREDENTIALS = [
  /gh[pousr]_\w{30,}|github_pat_\w{22,}|(?:AKIA|ASIA)[A-Z0-9]{16}/iu,
  /sk-(?:proj-)?[\w-]{20,}|(?:sk|rk)_(?:live|test)_\w{16,}|xox[baprs]-[\w-]{10,}/iu,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/iu,
  /(?:api[_-]?key|password|secret|token)["'`]?\s*[:=]\s*["'`]?[\w.+/=-]{12,}/iu,
  /Authorization:\s*["'`]?Bearer\s+["'`]?[\w.+/=-]{12,}/iu,
  // Quoting or a non-letter distinguishes a standalone value from "Bearer authentication".
  /Bearer\s+(?:["'`]|(?=[\w.+/=-]*[0-9+/=_-]))[\w.+/=-]{12,}/iu,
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

export function checkSecrets(text: string): void {
  if (
    CREDENTIALS.some((pattern) => pattern.test(text)) ||
    (text.match(/[\w+/=-]{32,}/gu) ?? []).some(randomToken)
  )
    throw new PossibleSecret()
}
