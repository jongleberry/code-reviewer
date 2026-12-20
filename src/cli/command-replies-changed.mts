type Git = (args: string[]) => Promise<string>

/** The files changed between two commits, and the old path of each one a rename moved. */
export type Changed = { files: string[]; renamedFrom: Map<string, string> }

/** Every file changed from the reviewed commit to the head (renames followed), by local git; empty when git cannot say. */
export async function changedSince(
  git: Git,
  tree: string,
  reviewed: string,
  head: string,
): Promise<Changed> {
  const changed: Changed = { files: [], renamedFrom: new Map() }
  try {
    const out = await git(['-C', tree, 'diff', '--name-status', '-M', '-z', reviewed, head])
    const fields = out.split('\0')
    for (let at = 0; at < fields.length; at += 1) {
      const status = fields[at] as string
      if (status === '') continue
      if (status.startsWith('R') || status.startsWith('C')) {
        const [from, to] = [fields[at + 1], fields[at + 2]]
        at += 2
        if (!from || !to) break
        changed.files.push(to)
        if (status.startsWith('R')) changed.renamedFrom.set(to, from)
      } else {
        const path = fields[at + 1]
        at += 1
        if (path) changed.files.push(path)
      }
    }
    return changed
  } catch {
    return { files: [], renamedFrom: new Map() }
  }
}
