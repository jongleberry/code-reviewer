/** The Markdown and HTML links of a description, read before its `#N` references are. */

export const LOCAL_REF = /(?<![\w/&#.-])#(\d+)\b/gu

// Keep offsets and a visible token so words across a reference never form a phrase.
export const maskRef = (match: string) => '@'.repeat(match.length)

export const CROSS_REF = /(?<![\w/.-])([\w.-]+\/[\w.-]+)#(\d+)\b/gu

// A label may hold escaped brackets and one level of bracket pairs. No part of either pattern reads
// far past the start of the next link, so both stay linear.
const LINK =
  /(?<!\\)\[((?:\\.|[^[\]\\\n]|\[(?:\\.|[^[\]\\\n])*\])*)\]\((?:<(https?:\/\/[^<>\n]*)>|(https?:\/\/(?:[^)\s\]]|\](?!\())*))(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?\)/gu
const ANCHOR_TAG = /<(\/?)a(?=[\s/>])((?:[^<>"']|"[^"<]*"|'[^'<]*')*)>/giu
const ATTRIBUTE = /([^\s"'/<=>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/gu

// `redirect.github.com` is the host Dependabot links through so as not to notify the other side.
const REDIRECT = 'https://redirect.github.com/'
/** Ends the URL of a link that was HTML, whose text is read as a redirect link's is. */
const FROM_HTML = '#from-html'
const ISSUE_URL =
  /^https:\/\/(?:redirect\.)?github\.com\/([\w.-]+\/[\w.-]+\/(?:issues|pull)\/\d+)\b/u

const issuePath = (url: string) => ISSUE_URL.exec(url)?.[1]

/** The `owner/repo#N` a link's text names, which holds wherever the link goes. */
const namedIn = (label: string) => label.match(CROSS_REF) ?? []

function hrefOf(attributes: string): string | undefined {
  for (const [, name, double, single, bare] of attributes.matchAll(ATTRIBUTE)) {
    if (name?.toLowerCase() === 'href') return (double ?? single ?? bare ?? '').trim()
  }
  return undefined
}

/**
 * An HTML link to an issue becomes a Markdown one; any other leaves its text, lines and all. The
 * space keeps a backslash from escaping the link.
 */
function rewritten(href: string, label: string): string {
  const path = issuePath(href)
  if (!path) return label.replace(LOCAL_REF, maskRef)
  return ` [${label.replace(/[[\]\\\r\n]/gu, ' ')}](https://github.com/${path}${FROM_HTML})`
}

/**
 * Read each HTML link by the rule for Markdown links. The text of a link nothing closes ends with
 * its line, or at the next link.
 */
export function htmlAsMarkdown(text: string): string {
  let out = ''
  let copied = 0
  let open: { href: string; from: number; label: number } | undefined
  const write = (end: number, after: number) => {
    if (!open) return
    out += text.slice(copied, open.from) + rewritten(open.href, text.slice(open.label, end))
    copied = after
    open = undefined
  }
  const unclosed = (limit: number) => {
    if (!open) return
    const line = text.slice(open.label, limit).indexOf('\n')
    const end = line < 0 ? limit : open.label + line
    write(end, end)
  }
  for (const tag of text.matchAll(ANCHOR_TAG)) {
    const after = tag.index + tag[0].length
    if (tag[1]) {
      write(tag.index, after)
      continue
    }
    unclosed(tag.index)
    const href = hrefOf(tag[2] as string)
    if (href !== undefined) open = { href, from: tag.index, label: after }
  }
  unclosed(text.length)
  return out + text.slice(copied)
}

/**
 * A link to an issue or pull request becomes what `toIssue` returns for it. The text of any other
 * link keeps its place, but its `#N` is not this repository's.
 */
export function replaceLinks(
  text: string,
  toIssue: (link: string, label: string, url: string, offset: number) => string,
): string {
  return text.replace(LINK, (link: string, label: string, ...rest) => {
    const [angled, bare, offset] = rest as [string | undefined, string | undefined, number]
    const url = (angled ?? bare) as string
    const path = issuePath(url)
    if (path) {
      // GitHub's own Markdown links have always stood for their destination alone.
      const named = url.startsWith(REDIRECT) || url.endsWith(FROM_HTML) ? namedIn(label) : []
      return toIssue(link, label, [`https://github.com/${path}`, ...named].join(' '), offset)
    }
    return `[${label.replace(LOCAL_REF, maskRef)}${link.slice(label.length + 1)}`
  })
}
