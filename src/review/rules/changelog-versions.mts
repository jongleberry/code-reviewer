import { compare, valid } from '../../../vendor/semver.mjs'

export function versionOf(text: string): string | undefined {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?([-+].*)?$/u.exec(text)
  if (!match) return undefined
  return (
    valid([match[1], match[2] ?? '0', match[3] ?? '0'].join('.') + (match[4] ?? '')) ?? undefined
  )
}

// A rolling action tag covers its release series, including later patches.
export function compareRefs(a: string, b: string) {
  const left = versionOf(a) as string
  const right = versionOf(b) as string
  const rolling = /^\d+(?:\.\d+)?$/u
  if (rolling.test(b) && a.startsWith(b + '.')) return -1
  if (rolling.test(a) && b.startsWith(a + '.')) return 1
  return compare(left, right)
}
