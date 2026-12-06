import { logger } from '../logger.mts'

export type PasswordRules = { minLength: number; requireDigit: boolean; requireSymbol: boolean }

export const DEFAULT_RULES: PasswordRules = {
  minLength: 12,
  requireDigit: true,
  requireSymbol: false,
}

const SYMBOL = /[^A-Za-z0-9]/u

/** The reasons a password is rejected, in the order a form should show them. */
export function passwordProblems(password: string, rules: PasswordRules = DEFAULT_RULES): string[] {
  const problems: string[] = []
  if (password.length < rules.minLength) problems.push(`use at least ${rules.minLength} characters`)
  if (rules.requireDigit && !/\d/u.test(password)) problems.push('include a digit')
  if (rules.requireSymbol && !SYMBOL.test(password)) problems.push('include a symbol')
  if (/^(.)\1+$/u.test(password)) problems.push('do not repeat one character')
  return problems
}

export function checkPassword(password: string, rules?: PasswordRules): boolean {
  const problems = passwordProblems(password, rules)
  if (problems.length > 0) logger.info('password rejected', { problems: problems.length })
  return problems.length === 0
}

export function strengthBand(password: string): 'weak' | 'fair' | 'strong' {
  const classes = [/[a-z]/u, /[A-Z]/u, /\d/u, SYMBOL].filter((test) => test.test(password)).length
  if (password.length >= 16 && classes >= 3) return 'strong'
  return password.length >= 10 && classes >= 2 ? 'fair' : 'weak'
}
