/** The Markdown and HTML links of a description, read before its `#N` references are. */

export const LOCAL_REF = /(?<![\w/&#.-])#(\d+)\b/gu

// Keep offsets and a visible token so words across a reference never form a phrase.
export const maskRef = (match: string) => '@'.repeat(match.length)

// No part of either pattern reads past the start of the next link, so both stay linear.
const LINK =
  /\[([^[\]\n]*)\]\((https?:\/\/(?:[^)\s\]]|\](?!\())*)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?\)/gu
const ANCHOR_TAG = /<(\/?)a(?=[\s/>])((?:[^<>"']|"[^"<]*"|'[^'<]*')*)>/giu
const ATTRIBUTE = /([^\s"'/<=>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/gu

// `redirect.github.com` is the host Dependabot links through so as not to notify the other side.
const ISSUE_URL =
  /^https:\/\/(?:redirect\.)?github\.com\/([\w.-]+\/[\w.-]+)\/(issues|pull)\/(\d+)\b/u
/** Where a link goes when it goes to no issue or pull request. */
const ELSEWHERE = 'https://link.invalid'

function issueUrl(url: string): string | undefined {
  const match = ISSUE_URL.exec(url)
  return match ? `https://github.com/${match[1]}/${match[2]}/${match[3]}` : undefined
}

function hrefOf(attributes: string): string | undefined {
  for (const [, name, double, single, bare] of attributes.matchAll(ATTRIBUTE)) {
    if (name?.toLowerCase() === 'href') return (double ?? single ?? bare ?? '').trim()
  }
  return undefined
}

/**
 * Write each HTML link as a Markdown link, so one rule reads both. The text of a link nothing
 * closes ends with its line, or at the next link.
 */
export function htmlAsMarkdown(text: string): string {
  let out = ''
  let copied = 0
  let open: { href: string; from: number; label: number } | undefined
  const write = (end: number, after: number) => {
    if (!open) return
    const label = text.slice(open.label, end).replace(/[[\]\r\n]/gu, ' ')
    out += `${text.slice(copied, open.from)}[${label}](${issueUrl(open.href) ?? ELSEWHERE})`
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
  return text.replace(LINK, (link: string, label: string, url: string, offset: number) => {
    const issue = issueUrl(url)
    if (issue) return toIssue(link, label, issue, offset)
    return `[${label.replace(LOCAL_REF, maskRef)}${link.slice(label.length + 1)}`
  })
}
