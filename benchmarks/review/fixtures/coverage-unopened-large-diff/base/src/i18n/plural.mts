import { logger } from '../logger.mts'

export type Forms = { one: string; other: string; few?: string; many?: string }

const rules = new Map<string, Intl.PluralRules>()

function rulesFor(locale: string): Intl.PluralRules {
  let found = rules.get(locale)
  if (found === undefined) {
    found = new Intl.PluralRules(locale)
    rules.set(locale, found)
  }
  return found
}

export function pluralize(locale: string, count: number, forms: Forms): string {
  const category = rulesFor(locale).select(count)
  const form = forms[category as keyof Forms]
  if (form === undefined) {
    logger.debug('plural form missing, using other', { locale, category })
    return forms.other.replace('{count}', String(count))
  }
  return form.replace('{count}', String(count))
}

export function ordinal(locale: string, n: number): string {
  const suffixes: Record<string, string> = { one: 'st', two: 'nd', few: 'rd', other: 'th' }
  const category = new Intl.PluralRules(locale, { type: 'ordinal' }).select(n)
  return `${n}${suffixes[category] ?? 'th'}`
}
