import type { LabelIo } from './labels.mts'

export type Fake = LabelIo & { set: Set<string>; calls: string[] }

export function fakeIo(
  initial: string[],
  held?: string | Error,
  placements = 1,
  pushedAfter?: string,
): Fake {
  const set = new Set(initial)
  const calls: string[] = []
  return {
    set,
    calls,
    async labels() {
      return [...set]
    },
    async add(names, unlessPresent) {
      if (unlessPresent) {
        const current = await this.labels()
        if (unlessPresent.some((name) => current.includes(name))) return current
      }
      calls.push(`add:${names.join(',')}`)
      for (const name of names) set.add(name)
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
