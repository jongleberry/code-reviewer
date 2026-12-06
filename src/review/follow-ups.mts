import { extraPillar } from './pillar-name.mts'

/** The name a failed follow-up subagent is listed under in `skipped`. Reserved: a config may not use it. */
export const FOLLOW_UP_PILLAR = extraPillar('follow-up')

/** The step of a follow-up subagent in `models.steps`. */
export const FOLLOW_UP_STEP = 'followUp'

/**
 * The most questions the verifier may send in one round. Each is a fresh subagent run, so the cap
 * bounds a round's cost; three matches the coverage pass's subagent cap, and a verifier with more
 * than three open reads should ask the author instead.
 */
export const FOLLOW_UPS_PER_ROUND = 3

/** The most paths one question names; the subagent reads the code around them too. */
export const FOLLOW_UP_PATHS = 6

/** A follow-up subagent answers one question from a few files. */
export const FOLLOW_UP_MAX_TURNS = 20
