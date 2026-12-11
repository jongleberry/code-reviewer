import { join } from 'node:path'

/** Where each review's run directory is kept: one directory per review, never shared. */
export const runsDir = (stateDir: string): string => join(stateDir, 'runs')
