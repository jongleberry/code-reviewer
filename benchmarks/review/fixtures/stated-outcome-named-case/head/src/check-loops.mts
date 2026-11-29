export type Policy = 'report' | 'advise' | 'ignore'

export interface Loop {
  method: string
  callbackBody: string | null
  calleeName?: string
  line: number
}

export interface Diagnostic {
  line: number
  message: string
}

const BANNED = /\bquery\(/
const CHECKED_METHODS = new Set(['map', 'forEach', 'filter', 'flatMap'])

export function checkLoops(loops: Loop[], policy: Policy): Diagnostic[] {
  const out: Diagnostic[] = []
  for (const loop of loops) {
    if (!CHECKED_METHODS.has(loop.method)) continue
    if (loop.calleeName !== undefined) continue
    if (loop.callbackBody === null) {
      if (policy === 'ignore') continue
      out.push({
        line: loop.line,
        message: `${policy}: callback of ${loop.method} could not be resolved`,
      })
      continue
    }
    if (BANNED.test(loop.callbackBody)) {
      out.push({ line: loop.line, message: 'query inside a loop' })
    }
  }
  return out
}
