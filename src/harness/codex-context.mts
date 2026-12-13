import { lstatSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { REQUESTED_OUTPUT_BYTES } from './codex-args.mts'
import { MODEL_OUTPUT_BYTES, STARTUP_WARNING } from './codex-reads.mts'

type InlineContext = { path: string; text: string }

export type CommandLocation = {
  cwd: string
  addDirs: readonly string[]
  context?: InlineContext | undefined
}

/** Supply the staged file in the user turn when a default shell read would cut it. */
export function inlineContext(path: string | undefined): InlineContext | undefined {
  if (path === undefined) return undefined
  const file = lstatSync(path, { throwIfNoEntry: false })
  if (!file?.isFile() || file.size <= MODEL_OUTPUT_BYTES || file.size > REQUESTED_OUTPUT_BYTES)
    return undefined
  return { path, text: readFileSync(path, 'utf8') }
}

/** Only a verified, single-file reread of the same prompt data can skip the size warning. */
export function suppliedInPrompt(
  { cwd, context }: CommandLocation,
  paths: readonly string[],
  output: string,
): boolean {
  return (
    context !== undefined &&
    paths.length === 1 &&
    resolve(cwd, paths[0] as string) === resolve(context.path) &&
    output.replace(STARTUP_WARNING, '') === context.text
  )
}
