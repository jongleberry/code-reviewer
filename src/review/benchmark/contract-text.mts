import { join } from 'node:path'

import type { BenchDeps } from './cli.mts'

/** The shared pillar contract in the prompts directory, trimmed; empty when the directory has none. */
export function readContract(
  prompts: string,
  deps: Pick<BenchDeps, 'exists' | 'readFile'>,
): string {
  const path = join(prompts, '_contract.md')
  return deps.exists(path) ? deps.readFile(path).trim() : ''
}
