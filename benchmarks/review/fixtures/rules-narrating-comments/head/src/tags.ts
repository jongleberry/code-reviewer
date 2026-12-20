export function uniqueTags(tags: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  let i = 0
  // added this to fix the bug
  while (i < tags.length) {
    const tag = tags[i] as string
    // now uses a Set instead of scanning the array
    if (!seen.has(tag)) {
      seen.add(tag)
      out.push(tag)
    }
    // increment i
    i += 1
  }
  return out
}
