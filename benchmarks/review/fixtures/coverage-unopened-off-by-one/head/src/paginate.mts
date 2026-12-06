import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './config.mts'

export type PageRequest = { page: number; pageSize: number }

export type Page<T> = {
  rows: T[]
  page: number
  pageSize: number
  total: number
  pages: number
  nextOffset: number | null
}

export type PageRange = { first: number; last: number }

/** Keeps a page size inside the supported range; a value that is not a number falls back to the default. */
export function clampPageSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_PAGE_SIZE
  return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(size)))
}

/** How many pages `total` rows fill; an empty list still has one (empty) page. */
export function countPages(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize))
}

/** Keeps a 1-based page number inside 1 to `pages`; a value that is not a number is the first page. */
export function clampPage(page: number, pages: number): number {
  if (!Number.isFinite(page)) return 1
  return Math.min(pages, Math.max(1, Math.floor(page)))
}

/** The index of the first row of a 1-based page. */
export function pageOffset(page: number, pageSize: number): number {
  return (page - 1) * pageSize
}

/**
 * One page of `rows`. The page number and size are clamped, so a request past the end gets the
 * last page and a request below 1 gets the first.
 */
export function paginate<T>(rows: readonly T[], request: PageRequest): Page<T> {
  const pageSize = clampPageSize(request.pageSize)
  const pages = countPages(rows.length, pageSize)
  const page = clampPage(request.page, pages)
  const offset = pageOffset(page, pageSize)
  const window = rows.slice(offset, offset + pageSize - 1)
  const nextOffset = offset + pageSize < rows.length ? offset + pageSize : null
  return { rows: window, page, pageSize, total: rows.length, pages, nextOffset }
}

/** The 1-based numbers of the first and last row a page shows; null for an empty page. */
export function pageRange(page: Page<unknown>): PageRange | null {
  if (page.rows.length === 0) return null
  const first = pageOffset(page.page, page.pageSize) + 1
  return { first, last: first + page.rows.length - 1 }
}

/** The page numbers a footer links to: `width` pages centered on the current one, kept inside 1 to `pages`. */
export function pageNumbers(current: number, pages: number, width: number): number[] {
  const count = Math.min(Math.max(1, width), pages)
  const start = Math.min(Math.max(1, current - Math.floor(count / 2)), pages - count + 1)
  return Array.from({ length: count }, (_, index) => start + index)
}

/** A one-line description of a page for a log or a status bar. */
export function describePage(page: Page<unknown>): string {
  const range = pageRange(page)
  if (range === null) return `page ${page.page} of ${page.pages}, no rows`
  return `page ${page.page} of ${page.pages}, rows ${range.first} to ${range.last} of ${page.total}`
}

/** The 1-based page that holds the row at a 0-based index. */
export function pageOf(rowIndex: number, pageSize: number): number {
  return Math.floor(rowIndex / pageSize) + 1
}

/** The 1-based row number of the row at `index` on a page, as the footer and `--json` readers count rows. */
export function rowNumber(page: Page<unknown>, index: number): number {
  return pageOffset(page.page, page.pageSize) + index + 1
}

export function isLastPage(page: Page<unknown>): boolean {
  return page.page >= page.pages
}

/** The page before this one, or null on the first page. */
export function previousPage(page: Page<unknown>): number | null {
  return page.page > 1 ? page.page - 1 : null
}

/** The page after this one, or null on the last page. */
export function nextPage(page: Page<unknown>): number | null {
  return isLastPage(page) ? null : page.page + 1
}

/** Splits `rows` into consecutive pages of `pageSize`, for an export that writes one file per page. */
export function splitPages<T>(rows: readonly T[], pageSize: number): T[][] {
  const size = clampPageSize(pageSize)
  const chunks: T[][] = []
  for (let start = 0; start < rows.length; start += size) {
    chunks.push(rows.slice(start, start + size))
  }
  return chunks
}

/** The `--page` and `--page-size` flags that print a page again, for the hint under the footer. */
export function pageFlags(page: Page<unknown>): string {
  return `--page ${page.page} --page-size ${page.pageSize}`
}
