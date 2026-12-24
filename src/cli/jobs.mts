/** `--jobs N`: a positive whole number, or undefined when the flag is absent. */
export function parseJobs(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1) throw new Error('--jobs must be a positive integer.')
  return count
}
