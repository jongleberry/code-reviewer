import type { ReviewTarget } from '../targets.mts'

/**
 * `targets` plus a stand-in for each check a case that will not run names, so the case still
 * parses (and the caller drops it) when a `--rules-dir` override lacks that check.
 */
function withStandIns(targets: readonly ReviewTarget[], raw: unknown): readonly ReviewTarget[] {
  const item = Object(raw) as Record<string, unknown>
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
  const named = [
    ...list(item.expectedTargets),
    ...list(item.unwantedTargets),
    ...list(item.focus).map((entry) => (Object(entry) as { target?: unknown }).target),
  ].filter((name): name is string => typeof name === 'string')
  return [
    ...targets,
    ...named
      .filter((name) => !targets.some((target) => target.name === name))
      .map((name) => ({ name, when: '', point: '' })),
  ]
}

/**
 * The targets a case resolves its named checks against: `targets` for a case that runs (one in
 * `only`, or any when `only` is empty or omitted), else `targets` with stand-ins for its checks.
 */
export function targetsFor(
  targets: readonly ReviewTarget[] | undefined,
  raw: unknown,
  only: ReadonlySet<string> | undefined,
): readonly ReviewTarget[] | undefined {
  const id = (Object(raw) as { id?: unknown }).id
  return only === undefined || only.size === 0 || only.has(String(id))
    ? targets
    : withStandIns(targets ?? [], raw)
}
