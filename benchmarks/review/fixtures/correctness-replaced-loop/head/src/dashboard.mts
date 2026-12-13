import { reportsLoop } from './check.mts'

// The compact view replaces the detailed view's loop with a single summary row.
const detailed = { ownLoop: true }
const compact = { ownLoop: false, parent: detailed }

export const warnings = [detailed, compact].filter(reportsLoop)
