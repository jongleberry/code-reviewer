/** The mean of the readings, which have three decimals. Throws when there are none. */
export function mean(readings: readonly number[]): number {
  if (readings.length === 0) throw new Error('No readings')
  let sum = 0
  for (const reading of readings) sum += reading
  return sum / readings.length
}
