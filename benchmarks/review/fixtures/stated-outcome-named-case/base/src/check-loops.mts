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

export function checkLoops(loops: Loop[]): Diagnostic[] {
  const out: Diagnostic[] = []
  for (const loop of loops) {
    if (loop.callbackBody !== null && BANNED.test(loop.callbackBody)) {
      out.push({ line: loop.line, message: 'query inside a loop' })
    }
  }
  return out
}
