import { splitRepo } from '../gh-cli/index.mts'
import type { ModelPlan } from '../review/models.mts'
import type { PullTarget } from '../review/target.mts'
import type { ReviewDeps } from './deps.mts'

/** Read the PR directly for each review. A missing trust decision leaves other candidates available. */
export async function codexWebTrust(
  deps: Pick<ReviewDeps, 'runner'>,
  { repo, pr }: PullTarget,
  plan: ModelPlan,
) {
  const lists = [...Object.values(plan.steps), ...Object.values(plan.tiers)]
  if (!lists.some((list) => Array.isArray(list) && list.some((candidate) => candidate.webAccess)))
    return 'unavailable'
  const { owner, name } = splitRepo(repo)
  try {
    const raw = await deps.runner(owner, name)(['api', `repos/${repo}/pulls/${pr}`])
    const { author_association: association, user } = JSON.parse(raw) as {
      author_association?: string
      user?: { login?: string; type?: string }
    }
    if (association === 'OWNER' || association === 'MEMBER' || association === 'COLLABORATOR')
      return 'trusted'
    const login = user?.login?.toLowerCase()
    if (user?.type === 'Bot' && plan.webAccessBots?.some((bot) => bot.toLowerCase() === login))
      return 'trusted'
    return 'untrusted'
  } catch {
    return 'unavailable'
  }
}
