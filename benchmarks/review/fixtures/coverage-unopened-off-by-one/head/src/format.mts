import { EMPTY, pageFooter } from './messages.mts'
import type { Page } from './paginate.mts'
import type { Item } from './types.mts'

export function renderTable(page: Page<Item>): string {
  if (page.total === 0) return EMPTY
  const width = Math.max(...page.rows.map((item) => item.name.length))
  const lines = page.rows.map((item) => `${item.id}  ${item.name.padEnd(width)}  ${item.qty}`)
  return [...lines, pageFooter(page.page, page.pages, page.total)].join('\n')
}
