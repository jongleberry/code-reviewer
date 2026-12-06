import { extraPillar } from './pillar-name.mts'

/** The pillar name of the findings the coverage pass raises, and of its step in `models.steps`. Reserved: a config may not use it. */
export const COVERAGE_PILLAR = extraPillar('coverage')

/** The most changed files one coverage subagent is given; files past `maxSubagents` of them are left out. */
export const FILES_PER_SUBAGENT = 6

/** A coverage subagent reads up to six patches and the code around them. */
export const COVERAGE_MAX_TURNS = 30
