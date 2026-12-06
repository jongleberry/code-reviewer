import { logger } from '../logger.mts'

/** Cuts `text` to at most `max` characters on a word boundary and adds an ellipsis when it cut. */
export function truncate(text: string, max: number): string {
  if (max < 1) {
    logger.warn('truncate called with no room', { max })
    return ''
  }
  if (text.length <= max) return text
  const room = Math.max(1, max - 1)
  const cut = text.slice(0, room)
  const space = cut.lastIndexOf(' ')
  const head = space > room / 2 ? cut.slice(0, space) : cut
  return `${head.trimEnd()}\u2026`
}

export function middleEllipsis(text: string, max: number): string {
  if (text.length <= max) return text
  const keep = Math.max(2, max - 1)
  const left = Math.ceil(keep / 2)
  return `${text.slice(0, left)}\u2026${text.slice(text.length - (keep - left))}`
}

export function wrap(text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/u).filter(Boolean)) {
    if (line !== '' && line.length + 1 + word.length > width) {
      lines.push(line)
      line = word
    } else {
      line = line === '' ? word : `${line} ${word}`
    }
  }
  if (line !== '') lines.push(line)
  return lines
}
