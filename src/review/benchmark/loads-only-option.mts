import { otherHarness } from './harness-option.mts'

/** Checks the flags `bench --loads-only` cannot be combined with, before any work. */
export function assertLoadsOnly(values: {
  pillar?: string[]
  harness?: unknown
  [flag: string]: unknown
}): void {
  if (values.pillar === undefined) throw new Error('bench --loads-only needs --pillar.')
  for (const flag of ['judge', 'baseline', 'no-rules'])
    if (values[flag] !== undefined)
      throw new Error(`bench --loads-only cannot be combined with --${flag}.`)
  if (otherHarness(values.harness as string | undefined) !== undefined)
    throw new Error(
      'bench --loads-only needs --harness claude: other harnesses report no loaded skills.',
    )
}
