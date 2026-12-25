import { ReviewError } from './finding.mts'

export type DraftText = { source: string; text: string }

export class PossibleSecret extends ReviewError {
  readonly matches: DraftText[]

  constructor(matches: DraftText[]) {
    const locations = matches.map(({ source }) => source + ' [REDACTED]').join(', ')
    super(
      `Possible secret in outgoing review text (${locations}). Keep the draft private and edit it before posting.`,
    )
    this.matches = matches
  }
}

// A matching footer delimits a complete block even when the base64 was rewrapped.
// Without one, accept PEM, OpenSSH and MIME line widths and a padded final line.
const nextLine = String.raw`[ \t]*\r?\n[ \t]*`
const header = String.raw`-----BEGIN ([a-z0-9 ]*)PRIVATE KEY-----`
const footer = String.raw`-----END \1PRIVATE KEY-----`
const complete = String.raw`(?:${nextLine}[a-z0-9+/]+)*={0,2}${nextLine}${footer}`
const bodyLine = String.raw`(?:[a-z0-9+/]{64}|[a-z0-9+/]{70}|[a-z0-9+/]{76})(?=[ \t]*\r?$)`
const padded = String.raw`[a-z0-9+/]{1,75}={1,2}(?=[ \t]*\r?$)`
const incomplete = String.raw`(?:${nextLine}${bodyLine})*(?:${nextLine}${padded})?`
const PRIVATE_KEY = new RegExp(
  String.raw`${header}(?:[ \t]+[a-z0-9+/]{16,}={0,2})?(?:${complete}|${incomplete})`,
  'gim',
)

const CREDENTIALS = [
  /gh[pousr]_\w{30,}|github_pat_\w{22,}|(?:AKIA|ASIA)[A-Z0-9]{16}/giu,
  // The boundary keeps a word that ends in the prefix, such as "task-", from starting a key.
  /(?<![a-z0-9])(?:sk-(?:proj-)?[\w-]{20,}|(?:sk|rk)_(?:live|test)_\w{16,})/giu,
  /xox[baprs]-[\w-]{10,}/giu,
  PRIVATE_KEY,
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

// An extracted translation key: a camelCase sentence and a short hash. A random token almost never
// has this shape, and the credential patterns still apply to one that does.
const TRANSLATION_KEY = /^[a-z][a-zA-Z0-9]*_[0-9a-f]{8}$/u

// A whole GitHub link to a run, pull request, issue or commit, capturing its owner and repository.
// The lookbehind and lookahead reject a link with anything else attached to it.
const GITHUB_LINK =
  /(?<![\w+/=-])https:\/\/github\.com\/([a-z\d-]+)\/([\w.-]+)\/(?:actions\/runs\/\d+(?:\/attempts\/\d+)?(?:\/job\/\d+)?|pull\/\d+(?:\/files|\/commits\/[\da-f]{7,40})?|issues\/\d+|commit\/[\da-f]{7,40})(?:#(?:issuecomment-\d+|discussion_r\d+|pullrequestreview-\d+|step:\d+:\d+))?(?=[.,;:!?*]*(?:[\s)\]>`"']|$))/giu

/** Leave only the owner and repository of a link for the entropy check, at their own positions. */
function blankLink(link: string, owner: string, repo: string): string {
  return `${' '.repeat('https://github.com/'.length)}${owner} ${repo}`.padEnd(link.length)
}

const MASK = '[REDACTED]'

/** Use the same matches for the posting decision and the private inspection copies. */
export function maskSecrets(text: string, paths?: ReadonlySet<string>): string {
  // Match the original text so a shorter credential cannot split a key or high-entropy token.
  const spans: { start: number; end: number }[] = []
  for (const pattern of CREDENTIALS) {
    for (const match of text.matchAll(pattern)) {
      spans.push({ start: match.index, end: match.index + match[0].length })
    }
  }
  // Compare the whole filename, including extensions. Keep the original entropy boundaries.
  const citations = /`([^`\r\n]+)`|[\p{L}\p{M}\p{N}_@.+/=-]{32,}/gu
  for (const token of text.replace(GITHUB_LINK, blankLink).matchAll(citations)) {
    const path =
      token[1]?.replace(/(?::\d+(?:-\d+)?|#L\d+(?:-L\d+)?)$/u, '') ?? token[0].replace(/\.$/u, '')
    if (paths?.has(path)) continue
    for (const match of token[0].matchAll(/[\w+/=-]{32,}/gu)) {
      if (TRANSLATION_KEY.test(match[0])) continue
      const start = token.index + match.index
      if (randomToken(match[0])) spans.push({ start, end: start + match[0].length })
    }
  }
  let safe = ''
  let cursor = 0
  for (const { start, end } of spans.sort((a, b) => a.start - b.start)) {
    if (start >= cursor) safe += text.slice(cursor, start) + MASK
    cursor = Math.max(cursor, end)
  }
  return safe + text.slice(cursor)
}

// Only fixed labels and positions go into the public error. Masked context stays local.
export function checkDraft(texts: DraftText[], paths?: ReadonlySet<string>): void {
  const matches: DraftText[] = []
  for (const { source, text } of texts) {
    const masked = maskSecrets(text, paths)
    if (masked !== text) matches.push({ source, text: masked })
  }
  if (matches.length > 0) throw new PossibleSecret(matches)
}

export function checkSecrets(text: string, paths?: ReadonlySet<string>): void {
  checkDraft([{ source: 'body', text }], paths)
}
