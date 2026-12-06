export const accounts = new Map<string, { name: string }>()

/** Removes an account. */
export function removeUser(id: string): void {
  accounts.delete(id)
}
