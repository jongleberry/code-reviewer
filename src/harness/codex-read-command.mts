const LINE_RANGE = /^([1-9]\d*)(?:,(\d+))?p$/u
const COUNT = /^\d+$/u

/** The files a command names and the lines of them it prints, given all their lines in order. */
export type Read = {
  files: string[]
  view: (lines: string[]) => string[]
  numbered?: true
  excerpt?: { end: number; tail: boolean }
}

const all = (lines: string[]) => lines

/** Accept only simple file reads. Chains, pipes, redirects, globs and searches give no proof. */
export function parseRead(list: string[]): Read | undefined {
  const word = (at: number) => list[at] ?? ''
  const files = (from: number) => {
    const named = list.slice(from)
    return named.length > 0 && named.every((arg) => !arg.startsWith('-')) ? named : []
  }
  const read = (
    from: number,
    view: Read['view'],
    options: Pick<Read, 'numbered' | 'excerpt'> = {},
  ): Read | undefined => {
    const named = files(from)
    return named.length === 0 ? undefined : { files: named, view, ...options }
  }
  switch (word(0)) {
    case 'cat':
      return read(1, all)
    case 'nl':
      return word(1) === '-ba' ? read(2, all, { numbered: true }) : undefined
    case 'sed': {
      const range = LINE_RANGE.exec(word(2))
      if (word(1) !== '-n' || range === null || list.length !== 4) return undefined
      const from = Number(range[1])
      const end = Number(range[2] ?? from)
      return read(3, (lines) => lines.slice(from - 1, end), { excerpt: { end, tail: false } })
    }
    case 'head':
    case 'tail': {
      const long = word(1) === '-n'
      const count = long ? word(2) : word(1).slice(1)
      if (!COUNT.test(count) || !(long || word(1).startsWith('-'))) return undefined
      const n = Number(count)
      const view =
        word(0) === 'head'
          ? (lines: string[]) => lines.slice(0, n)
          : (lines: string[]) => lines.slice(Math.max(lines.length - n, 0))
      return read(long ? 3 : 2, view, { excerpt: { end: n, tail: word(0) === 'tail' } })
    }
    default:
      return undefined
  }
}
