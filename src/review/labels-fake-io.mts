import type { LabelIo } from './labels.mts'

export type Fake = LabelIo & { set: Set<string>; calls: string[] }

export function fakeIo(
  initial: string[],
  held?: string | Error,
  placements = 1,
  pushedAfter?: string,
): Fake {
  const set = new Set(initial)
  let reserved = false
  const release = async () => {
    reserved = false
  }
  const calls: string[] = []
  return {
    set,
    calls,
    async replyOwner() {
      return reserved ? release : undefined
    },
    async labels() {
      return [...set]
    },
    async add(names, replyBlockers) {
      calls.push(`add:${names.join(',')}`)
      if (replyBlockers && (reserved || replyBlockers.some((label) => set.has(label)))) return
      for (const name of names) set.add(name)
      if (replyBlockers) {
        reserved = true
        return release
      }
    },
    async remove(name) {
      calls.push(`remove:${name}`)
      set.delete(name)
    },
    async heldHead() {
      if (held instanceof Error) throw held
      return { head: held, placements, ...(pushedAfter === undefined ? {} : { pushedAfter }) }
    },
    async labeledBy() {
      return undefined
    },
  }
}
