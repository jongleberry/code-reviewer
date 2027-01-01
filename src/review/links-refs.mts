import { Asides } from './links-asides.mts'
import { CROSS_REF, htmlAsMarkdown, LOCAL_REF, maskRef, replaceLinks } from './links-markup.mts'

/** A pull request or issue, in this repository or another. */
export type Ref = { repo: string; number: number }
type Lookup = { found: ReadonlyMap<string, string | null>; probed: ReadonlySet<string> }

export const refKey = (ref: Ref) => `${ref.repo}#${ref.number}`
/** What tells two refs apart: GitHub ignores letter case in a repository's name. */
export const refIdentity = (ref: Ref) => refKey(ref).toLowerCase()

/** `#N` for this repository, `owner/repo#N` for another. */
export const refName = (ref: Ref, selfRepo: string) =>
  ref.repo === selfRepo ? `#${ref.number}` : refKey(ref)

const URL_REF = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/(\d+)\b/gu
/** A sentence that makes the reference a precondition rather than a mention. */
const DEPENDS =
  /\b(?:depends?\s+on|dependent\s+on|blocked\s+by|waiting\s+(?:on|for)|requires?|needs|after|stacked\s+on|based\s+on|builds?\s+on|merge\s+after|land\s+after)\b/iu

const withoutCode = (text: string) =>
  text.replace(/```[\s\S]*?```/gu, ' ').replace(/`[^`\n]*`/gu, ' ')

/** The description as its references are read: without code, and with one form of link. */
const readable = (text: string) => htmlAsMarkdown(withoutCode(text))

/** A label may make its destination, or a reference it names, a dependency, but nothing around it. */
function linkedLine(source: string, self: Ref, repositories?: Lookup) {
  const declared = new Set<number>()
  let removed = 0
  const line = replaceLinks(source, (link, label, refs, offset) => {
    const start = offset - removed
    if (label.trim().search(DEPENDS) === 0 || /\bdepends?\s+on\b/iu.test(label)) declared.add(start)
    const named = new Set(dependencyRefs(label, self, repositories).map(refIdentity))
    for (const { index, ref } of hitsOf(refs, self.repo))
      if (index > 0 && named.has(refIdentity(ref))) declared.add(start + index)
    removed += link.length - refs.length
    return refs
  })
  return { line, declared }
}

type Hit = { index: number; ref: Ref }

function hitsOf(text: string, selfRepo: string): Hit[] {
  const hits: Hit[] = []
  for (const match of text.matchAll(URL_REF)) {
    hits.push({ index: match.index, ref: { repo: match[1] as string, number: Number(match[2]) } })
  }
  const bare = text.replace(URL_REF, maskRef)
  for (const match of bare.matchAll(CROSS_REF)) {
    hits.push({ index: match.index, ref: { repo: match[1] as string, number: Number(match[2]) } })
  }
  const local = bare.replace(CROSS_REF, maskRef)
  for (const match of local.matchAll(LOCAL_REF)) {
    hits.push({ index: match.index, ref: { repo: selfRepo, number: Number(match[1]) } })
  }
  return hits.sort((left, right) => left.index - right.index)
}

const PROSE =
  /^(?:address(?:es|ed)?|tracks?|see|also|fix(?:es|ed)?|clos(?:e|es|ed)|resolv(?:e|es|ed)|refs?|references?|related|to|in|on|by|for|and|or|issue|pr|pull|request|after|requires?|needs|from|with|as|of)$/iu

// Lowercase only: `Before #7` may name a repository.
const DEADLINE =
  /(?<![\w./-])(?:before|until|till)(?:\/at)?\s+(?:(?:[Pp][Rr]|[Ii]ssue|[Pp]ull request|both|either|neither)\s+)?$/u

// `and is tracked in #9` drops #9 alone; `the change tracked in #7` names the prerequisite.
const TRACKING =
  /(?:\b(?:and|but)\s+|,\s*(?:(?:which|it)\s+)?|\b(?:is|are|was|were)\s+)(?:(?:is|are|was|were)\s+)?(?:tracked|tracking|followed\s+up)\s+(?:in|by|on|under)\s+(?:(?:PR|issue|pull request)\s+)?$/iu

// Lowercase only, to skip the repository lookup: a capitalized `Via #7` may name a repository.
const LOWERCASE_PROSE =
  /^(?:the|an?|this|that|these|those|its|our|their|my|your|each|every|any|some|about|above|across|against|along|among|around|at|behind|below|beside|besides|between|beyond|but|despite|during|except|inside|into|like|near|outside|over|past|per|since|than|through|towards?|under|unlike|upon|via|within|without)$/u

// Use the same reference forms for the next list item as for the first one.
function isList(tail: string, self: Ref): boolean {
  const rest = /^#\d+[ \t]*(?:,|(?:and|or|nor)\b)[ \t]*(\S+(?:[ \t]+#\d+)?)/iu.exec(tail)?.[1]
  return (
    rest !== undefined &&
    hitsOf(rest, self.repo).some(
      ({ index }) => index === 0 || /^[\w.-]+[ \t]+$/u.test(rest.slice(0, index)),
    )
  )
}

function precedingName(text: string, index: number, self: Ref): string | undefined {
  const word = /(?:^|[^#\w./-])((?=[\w.-]*\w)[\w.-]{1,100})[ \t]+$/u.exec(text.slice(0, index))?.[1]
  if (
    !word ||
    (/^(?:both|either|neither)$/iu.test(word) && isList(text.slice(index), self)) ||
    (/^nor$/iu.test(word) && /#\d+\s+nor\s+$/iu.test(text.slice(0, index))) ||
    PROSE.test(word.replace(/^[.]{3,}/u, '')) ||
    LOWERCASE_PROSE.test(word) ||
    word.toLowerCase() === self.repo.split('/')[1]?.toLowerCase()
  )
    return undefined
  return word
}

/** Probe the reviewed owner first, then owners named elsewhere in the description. */
export function repositoryCandidates(body: string, self: Ref, limit: number): string[] {
  const text = replaceLinks(readable(body), (_link, _label, url) => url)
  const hits = hitsOf(text, self.repo)
  const owners = new Set(
    [self.repo, ...hits.map(({ ref }) => ref.repo)].map((repo) => repo.split('/')[0]),
  )
  const candidates = new Set<string>()
  for (const { index } of hits) {
    if (text[index] !== '#') continue
    const name = precedingName(text, index, self)
    if (!name) continue
    for (const owner of owners) {
      candidates.add(`${owner}/${name}`)
      if (candidates.size >= limit) return [...candidates]
    }
  }
  return [...candidates]
}

/** How far back from a reference its precondition phrase may start, within one sentence. */
const GOVERNS = 80

function precedingProse(line: string, index: number, start = 0): string {
  const prefix = line.slice(start, index)
  const sentence = prefix.split(/[.;!?]\s/u).at(-1) as string
  return sentence.slice(-GOVERNS)
}

function uniqueBeside(self: Ref, refs: readonly Ref[]): Ref[] {
  const seen = new Set([refIdentity(self)])
  return refs.filter((ref) => {
    const isNew = !seen.has(refIdentity(ref))
    seen.add(refIdentity(ref))
    return isNew
  })
}

/** Every pull request or issue the text names, in order, once, without the pull request itself. */
export function extractRefs(
  body: string,
  self: Ref,
  repositories: ReadonlyMap<string, string | null> = new Map(),
): Ref[] {
  const text = replaceLinks(readable(body), (_link, _label, url) => url)
  const refs = hitsOf(text, self.repo).flatMap(({ index, ref }) => {
    if (text[index] !== '#') return [ref]
    const name = precedingName(text, index, self)
    if (!name) return [ref]
    const repo = repositories.get(name.toLowerCase())
    if (repo === null) return []
    if (repo) return [{ ...ref, repo }]
    // An unconfirmed proper name or slug is ambiguous. Keep ordinary lowercase prose local.
    const line = text.slice(text.lastIndexOf('\n', index) + 1, index)
    return DEPENDS.test(precedingProse(line, line.length)) || /[A-Z0-9_.-]/u.test(name) ? [] : [ref]
  })
  return uniqueBeside(self, refs)
}

/** Prerequisites introduced by a phrase such as "depends on #1 and #2" or "after #3". */
export function dependencyRefs(
  text: string,
  self: Ref,
  repositories?: Lookup,
  report?: (problem: string) => void,
): Ref[] {
  const lines = readable(text).split(/\r?\n/u)
  return uniqueBeside(
    self,
    lines.flatMap((source) => {
      const { line, declared } = linkedLine(source, self, repositories)
      // Repository names such as owner/after must not govern later references.
      const prose = line.replace(URL_REF, maskRef).replace(CROSS_REF, maskRef)
      const asides = new Asides(prose)
      return hitsOf(line, self.repo).flatMap(({ index, ref }) => {
        asides.advance(index)
        const name = line[index] === '#' ? precedingName(line, index, self) : undefined
        const prefix = precedingProse(asides.outer, index, asides.start)
        const repo = name ? repositories?.found.get(name.toLowerCase()) : undefined
        const label = /[\w.-]+\s+$/u.exec(prefix)
        const local = label?.[0].trim().toLowerCase() === self.repo.split('/')[1]?.toLowerCase()
        const deadline =
          DEADLINE.test(prefix) ||
          (label && (repo || local) && DEADLINE.test(prefix.slice(0, label.index)))
        if (deadline) asides.start = index
        const skip = deadline || TRACKING.test(prefix) || !DEPENDS.test(prefix)
        if (!declared.has(index) && skip) return []
        if (!name) return [ref]
        if (repo === null) return []
        if (repo?.toLowerCase() === self.repo.toLowerCase()) return [ref]
        // A word looked up under every owner and found nowhere is prose: "turn #8" stays local.
        // Without a complete lookup, the reference is left out.
        if (!repo) return repositories?.probed.has(name.toLowerCase()) ? [ref] : []
        // Only echo the author's text. A canonical name or even a confirmed match may be private.
        report?.(`Please clarify which repository you mean by \`${name} #${ref.number}\`.`)
        return [{ ...ref, repo }]
      })
    }),
  )
}
