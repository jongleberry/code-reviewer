/** Reads a comma-separated list of tags, which may end with a comma. Throws on a tag with no text. */
export function parseTags(text: string): string[] {
  const tags = text
    .trim()
    .replace(/,$/, '')
    .split(',')
    .map((tag) => tag.trim())
  if (tags.some((tag) => tag === '')) throw new Error(`Empty tag in "${text}"`)
  return tags
}
