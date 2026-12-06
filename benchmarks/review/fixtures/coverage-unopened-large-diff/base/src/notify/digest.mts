import { logger } from '../logger.mts'

export type Notice = { userId: string; kind: string; text: string; at: number }

export type Digest = { userId: string; groups: Record<string, string[]>; count: number }

/** Groups a user's notices by kind, oldest first, so one email replaces many. */
export function buildDigest(userId: string, notices: readonly Notice[]): Digest | undefined {
  const mine = notices.filter((notice) => notice.userId === userId).sort((a, b) => a.at - b.at)
  if (mine.length === 0) return undefined
  const groups: Record<string, string[]> = {}
  for (const notice of mine) (groups[notice.kind] ??= []).push(notice.text)
  return { userId, groups, count: mine.length }
}

export function digestsFor(notices: readonly Notice[]): Digest[] {
  const users = [...new Set(notices.map((notice) => notice.userId))]
  const digests = users.flatMap((userId) => buildDigest(userId, notices) ?? [])
  logger.info('digests built', { users: users.length, notices: notices.length })
  return digests
}

export function renderText(digest: Digest): string {
  const sections = Object.entries(digest.groups).map(
    ([kind, texts]) => `${kind} (${texts.length})\n${texts.map((text) => `- ${text}`).join('\n')}`,
  )
  return sections.join('\n\n')
}
