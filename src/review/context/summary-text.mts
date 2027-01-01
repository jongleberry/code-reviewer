import { squash } from '../squash.mts'

/** Repeats until nothing changes, so removing one comment cannot leave another behind. */
function withoutComments(body: string): string {
  let text = body
  let previous: string
  do {
    previous = text
    text = text.replace(/<!--[\s\S]*?-->/gu, '')
  } while (text !== previous)
  return text
}

/**
 * A review summary as it is saved for the verifier: the lines kept, without the HTML comments and
 * images no reader sees. Undefined when the short line of `context.md` already shows all of it.
 */
export function fullSummary(body: string): string | undefined {
  const text = withoutComments(body)
    .replace(/<picture>[\s\S]*?<\/picture>\s*/gu, '')
    .trim()
  const hidden = /<details>\s*<summary>/u.test(text)
  // Compared on `body`, which the short line is cut from: there each comment takes up a space.
  const cut = squash(body) !== squash(body, Number.POSITIVE_INFINITY)
  return hidden || cut ? text : undefined
}
