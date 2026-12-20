export function uniqueTags(tags: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  let i = 0
  while (i <= tags.length) {
    const tag = tags[i] as string
    if (!seen.has(tag)) {
      seen.add(tag)
      out.push(tag)
    }
    i += 1
  }
  return out
}
