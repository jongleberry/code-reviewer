/** Reads a comma-separated list of tags. Throws on a tag with no text. */
export function parseTags(text: string): string[] {
  const tags = text.split(',').map((tag) => tag.trim())
  if (tags.some((tag) => tag === '')) throw new Error(`Empty tag in "${text}"`)
  return tags
}
