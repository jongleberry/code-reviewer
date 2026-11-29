export type Policy = 'report' | 'advise' | 'ignore'

export interface Statement {
  kind: 'assign' | 'declare' | 'call'
  name: string
  line: number
}

export interface Diagnostic {
  line: number
  message: string
}

export function checkCalls(statements: Statement[], helpers: Set<string>): Diagnostic[] {
  const out: Diagnostic[] = []
  for (const statement of statements) {
    if (statement.kind === 'call' && helpers.has(statement.name)) {
      out.push({ line: statement.line, message: `call to ${statement.name} reaches a sink` })
    }
  }
  return out
}
