import { logger } from '../logger.mts'

export type Template = { subject: string; body: string }

const PLACEHOLDER = /\{\{\s*([a-zA-Z_][\w.]*)\s*\}\}/gu

function lookup(data: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((value, part) => {
    return value !== null && typeof value === 'object'
      ? (value as Record<string, unknown>)[part]
      : undefined
  }, data)
}

/** Fills `{{ name }}` placeholders; a missing value leaves the placeholder text visible. */
export function fill(text: string, data: Record<string, unknown>): string {
  return text.replace(PLACEHOLDER, (whole, path: string) => {
    const value = lookup(data, path)
    if (value === undefined || value === null) {
      logger.warn('template value missing', { path })
      return whole
    }
    return String(value)
  })
}

export function render(template: Template, data: Record<string, unknown>): Template {
  return { subject: fill(template.subject, data), body: fill(template.body, data) }
}

export function placeholders(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1] as string))]
}
