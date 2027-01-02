/** A title as version 1 of the links wrote it: spaces become underscores. */
export function legacySlug(title: string): string {
  return title.replaceAll(' ', '_')
}
