export const EMPTY = 'No items.'

export const pageFooter = (page: number, pages: number, total: number): string =>
  `Page ${page} of ${pages} (${total} items)`
