// Grouped pins list each package tag followed by the shared release tag.
export async function fetchReleaseTag(
  tags: string[],
  refs: Map<string, string>,
  fetch: (object: string) => Promise<string>,
  verifyCommit: (object: string) => Promise<string>,
) {
  if (tags.length <= 2) {
    const tag = tags.find((name) => refs.has(name))
    if (!tag) return undefined
    const object = refs.get(tag) as string
    await fetch(object)
    return { tag, object }
  }

  const shared = tags.at(-1) as string
  const first = tags[0] as string
  const peeled = (tag: string) => refs.get(tag + '^{}') ?? refs.get(tag)
  for (const tag of [shared, first]) {
    const object = refs.get(tag)
    if (!object) continue
    if (tag === first && !tags.slice(1, -1).every((name) => peeled(name) === peeled(first)))
      continue
    try {
      await fetch(object)
      await verifyCommit(object)
      return { tag, object }
    } catch {
      // An unavailable or non-commit tag cannot establish a grouped release.
    }
  }
  return undefined
}
