import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Judgment } from '../review/replies/judge.mts'
import { maskSecrets, type PossibleSecret } from '../review/secrets.mts'

export function saveHeldReplies(
  runDir: string,
  judgments: readonly Judgment[],
  error: PossibleSecret,
): string {
  const path = join(runDir, `held-replies-${randomUUID()}.json`)
  const masked = judgments.map(({ thread, outcome, severity, why }) => ({
    thread,
    outcome,
    severity,
    why: maskSecrets(why),
  }))
  try {
    mkdirSync(runDir, { recursive: true, mode: 0o700 })
    writeFileSync(
      path,
      JSON.stringify({ judgments: masked, matches: error.matches }, null, 2) + '\n',
      {
        flag: 'wx',
        mode: 0o600,
      },
    )
    return `${error.message} Inspect masked judgments and matches privately at ${path}`
  } catch {
    return `${error.message} The reviewer could not save masked judgments in ${runDir}.`
  }
}
