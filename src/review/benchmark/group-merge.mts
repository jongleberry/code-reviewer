import { GroupedStepFailure } from '../../harness/failure-commands.mts'
import { describeStepFailure } from '../../harness/runner.mts'
import { joinedCommands, type PillarOutput } from '../run/pillar-output.mts'
import { addUsage, type Usage } from './usage.mts'

/** The harness record of a failure that names none, such as an error thrown before a harness ran. */
export const NOT_RAN = { harness: 'none', model: 'none', waitedMs: 0 }

/**
 * Runs one model call per item and merges the answers into one result: findings in item order,
 * the union of skills, reads and searches, cost and turns summed. The calls run one after another,
 * as `--jobs` counts a case as one run, and a call that fails fails the case at once, charged for
 * the calls that finished (their usage and shell commands are kept; their findings are not published). One item is one call whose answer is
 * kept whole.
 */
export async function runInGroups<Item, Output extends PillarOutput>(
  items: readonly Item[],
  run: (item: Item) => Promise<Output>,
): Promise<PillarOutput | Output> {
  if (items.length === 1) return run(items[0] as Item)
  const outputs: Output[] = []
  for (const item of items) {
    try {
      outputs.push(await run(item))
    } catch (error) {
      const failure = describeStepFailure(error)
      const spent = outputs.reduce<Usage | null>(
        (total, output) => addUsage(total, output.usage),
        failure.usage,
      )
      throw new GroupedStepFailure(
        failure.message,
        spent,
        failure.ran ?? NOT_RAN,
        error,
        joinedCommands(outputs).commands ?? [],
      )
    }
  }
  const union = (key: 'skills' | 'reads' | 'searches') => [
    ...new Set(outputs.flatMap((output) => output[key])),
  ]
  return {
    findings: outputs.flatMap((output) => output.findings),
    friction: outputs.flatMap((output) => output.friction),
    skills: union('skills'),
    reads: union('reads'),
    searches: union('searches'),
    ...joinedCommands(outputs),
    usage: outputs.reduce<PillarOutput['usage'] | null>(
      (total, output) => addUsage(total, output.usage),
      null,
    ) as PillarOutput['usage'],
  }
}
