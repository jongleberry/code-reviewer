import { userInfo } from 'node:os'
import { join } from 'node:path'

/** The config home of the account that runs this process, whatever HOME and XDG_CONFIG_HOME say. */
export function accountConfigHome(): string | undefined {
  try {
    return join(userInfo().homedir, '.config', 'code-reviewer')
  } catch {
    return undefined
  }
}
