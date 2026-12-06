import { accounts } from '../users/store.mts'

/** Lists account ids. */
export function listUsers(): string[] {
  return [...accounts.keys()]
}
