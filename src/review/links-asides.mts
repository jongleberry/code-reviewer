/**
 * Walks a line's prose left to right through parenthesized asides. A deadline or precondition
 * inside an aside governs only that aside: closing it restores the outer start and masks its text.
 */
export class Asides {
  readonly #starts: number[] = []
  readonly #opens: number[] = []
  #cursor = 0
  /** The prose with every closed aside masked, keeping offsets. */
  outer: string
  /** Where the precondition that governs the next reference may begin. */
  start = 0

  readonly prose: string

  constructor(prose: string) {
    this.prose = prose
    this.outer = prose
  }

  /** Moves to `index`, entering and leaving asides on the way. */
  advance(index: number): void {
    for (; this.#cursor < index; this.#cursor += 1) {
      const char = this.prose[this.#cursor]
      if (char === '(') {
        this.#starts.push(this.start)
        this.#opens.push(this.#cursor)
      }
      if (char !== ')') continue
      this.start = this.#starts.pop() ?? this.start
      const open = this.#opens.pop()
      if (open === undefined) continue
      const end = this.#cursor + 1
      // Keep sentence breaks and spacing, so a clause the aside ends stays ended.
      const masked = this.outer
        .slice(open, end)
        .replace(/[^.;!?\s]/gu, (char) => '@'.repeat(char.length))
      this.outer = this.outer.slice(0, open) + masked + this.outer.slice(end)
    }
  }
}
