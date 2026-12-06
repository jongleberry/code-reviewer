/** Which feature flag guards which path; a path not listed is always served. */
export const FLAG_FOR_PATH: Record<string, string> = {
  '/export.csv': 'csv-export',
}

const FLAGS: Record<string, boolean> = { 'csv-export': false }

/** Whether a flag is on; flags start off. */
export function flagIsOn(flag: string): boolean {
  return FLAGS[flag] ?? false
}
