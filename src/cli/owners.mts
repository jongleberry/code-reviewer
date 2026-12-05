/** The logins of a `--owner` value: one login or a comma list; empty entries are dropped. */
export function parseOwners(text: string | undefined): string[] {
  return (text ?? '').split(',').filter((owner) => owner !== '')
}

/**
 * A usage error for a command that takes one `--owner` login but was given a comma list, which it
 * would read as a single login. Only `queue` and `wait` take a list.
 */
export function assertSingleOwner(text: string | undefined): void {
  if (text?.includes(',') === true) {
    throw new Error('--owner takes one login here; only queue and wait take a comma list.')
  }
}
