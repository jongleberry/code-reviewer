import { extraPillar } from './pillar-name.mts'

/** The pillar name of the findings the coverage pass raises, and of its step in `models.steps`. Reserved: a config may not use it. */
export const COVERAGE_PILLAR = extraPillar('coverage')

/** The most changed files one coverage subagent is given; files past `maxSubagents` of them are left out. */
export const FILES_PER_SUBAGENT = 6

/**
 * A full review of a whole pull request with at least this many changed files (all of them, as the
 * plan counts them) gets the pass whether or not the pillars read its source files. A pillar that
 * printed a file can still miss its defect: in saved reviews the pass raised findings no pillar had on
 * files already read, and did so more often the more files a pull request changed. The owner set 25.
 */
export const SECOND_LOOK_MIN_FILES = 25

/** A coverage subagent reads up to six patches and the code around them. */
export const COVERAGE_MAX_TURNS = 30
