import { takeDueParked } from '../review/park-record.mts'
import { key, vetRequests, type Batch, type HandleContext } from './handle.mts'

/**
 * Hands back the requests parked until a usage limit resets, once their time has passed. Each goes
 * through the checks of any request (open, request label still on, head not handled), so one that
 * was reviewed or closed meanwhile is dropped.
 */
export async function handleParked(
  ctx: HandleContext,
  owners: readonly string[],
  batch: Batch,
): Promise<void> {
  const newest = new Map<string, { pull: { repo: string; pr: number }; headSha: string | null }>()
  for (const pull of takeDueParked(ctx.deps.tracker(), owners))
    newest.set(key(pull), { pull, headSha: null })
  await vetRequests(newest, ctx, batch)
}
