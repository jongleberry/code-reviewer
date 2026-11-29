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

export function checkCalls(
  statements: Statement[],
  helpers: Set<string>,
  policy: Policy,
): Diagnostic[] {
  const out: Diagnostic[] = []
  const rebound = new Set<string>()
  for (const statement of statements) {
    if (statement.kind === 'assign') rebound.add(statement.name)
    if (statement.kind !== 'call') continue
    if (rebound.has(statement.name)) {
      if (policy === 'ignore') continue
      out.push({ line: statement.line, message: `${policy}: ${statement.name} is rebound` })
      continue
    }
    if (helpers.has(statement.name)) {
      out.push({ line: statement.line, message: `call to ${statement.name} reaches a sink` })
    }
  }
  return out
}
