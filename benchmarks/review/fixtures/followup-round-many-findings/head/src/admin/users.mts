import { removeUser } from '../users/store.mts'

/** Deletes an account by id. */
export function deleteUser(id: string): void {
  removeUser(id)
}
