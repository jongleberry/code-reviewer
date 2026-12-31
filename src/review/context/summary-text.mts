import { squash } from '../squash.mts'

/** Repeats until nothing changes, so removing one comment cannot leave another behind. */
function withoutComments(body: string): string {
  const next = body.replace(/<!--[\s\S]*?-->/gu, '')
  return next === body ? body : withoutComments(next)
}

/**
 * A review summary as it is saved for the verifier: the lines kept, without the HTML comments and
 * images no reader sees. Undefined when the short line of `context.md` already shows all of it.
 */
export function fullSummary(body: string): string | undefined {
  const text = withoutComments(body)
    .replace(/<picture>[\s\S]*?<\/picture>\s*/gu, '')
    .trim()
  const whole = squash(text, Number.POSITIVE_INFINITY)
  const hidden = /<details>\s*<summary>/u.test(text)
  return hidden || whole !== squash(text) ? text : undefined
}
