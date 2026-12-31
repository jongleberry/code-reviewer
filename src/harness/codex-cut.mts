import { resolve } from 'node:path'

import type { CommandLocation } from './codex-context.mts'
import { OUTPUT_BYTES } from './codex-args.mts'
import { codexResults, execResultCut, unwrapped } from './codex-commands.mts'
import type { Command } from './codex-commands.mts'

const COMMAND_SHOWN = 120

function describe(result: readonly Command[], run: string): string {
  const bytes = result.reduce((sum, { output }) => sum + Buffer.byteLength(output), 0)
  const commands = result.map(({ command }) =>
    unwrapped(command)
      .replaceAll(`${run}/`, '')
      .replaceAll(`"${run}"/`, '')
      .replaceAll(/\s+/gu, ' ')
      .slice(0, COMMAND_SHOWN),
  )
  // One command over the limit was cut. A script need not return all that its commands printed,
  // so several that are only over it together may not have been.
  const what =
    commands.length === 1
      ? `\`${commands[0]}\` was cut: it printed`
      : `one call of ${commands.length} commands (\`${commands.join('`, `')}\`) may have been cut: they printed`
  return `${what} ${bytes} bytes where one result holds ${OUTPUT_BYTES}`
}

/**
 * One line for each result of a run that was, or may have been, cut and held review input: more
 * output than one result holds, from one command or from the commands of one `functions.exec` call.
 */
export function cutInput(
  events: Iterable<Record<string, unknown>>,
  where: CommandLocation,
): string[] {
  const run = where.addDirs[0]
  if (run === undefined) return []
  return [...codexResults(events)]
    .filter((result) => execResultCut(result, where))
    .map((result) => describe(result, resolve(run)))
}
