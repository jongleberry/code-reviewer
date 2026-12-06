import { FOLLOW_UP_ROUNDS } from '../rules/follow-ups-parse.mts'
import { otherHarness } from './harness-option.mts'

/**
 * Checks `bench-verifier --follow-up-rounds` before any work and returns the rounds to offer (0, the
 * default, makes the one call a run has always made). The flag is not `--rounds`, which re-runs the
 * pillar agent in `bench`. A configuration problem names the flag.
 */
export function followUpRounds(values: { 'follow-up-rounds'?: string; harness?: string }): number {
  const given = values['follow-up-rounds']
  if (given === undefined) return 0
  if (!/^\d$/u.test(given) || Number(given) > FOLLOW_UP_ROUNDS.max)
    throw new Error(
      `bench-verifier --follow-up-rounds needs an integer from 0 to ${FOLLOW_UP_ROUNDS.max}, got "${given}".`,
    )
  if (Number(given) > 0 && otherHarness(values.harness) !== undefined)
    throw new Error(
      'bench-verifier --follow-up-rounds cannot be used with --harness: the follow-up subagents run on Claude, so the arm would mix harnesses.',
    )
  return Number(given)
}

/**
 * The part of the verifier run that offers follow-up rounds: the limit and the text of
 * `follow-up.md`, read once before any model call so a missing file stops the command and an edit
 * to the prompt changes the resume key. Empty at 0, which keeps the key of a run without rounds.
 */
export function followUpRun(
  rounds: number,
  readPrompt: () => string,
): { followUpRounds?: number; followUpPrompt?: string } {
  return rounds === 0 ? {} : { followUpRounds: rounds, followUpPrompt: readPrompt() }
}
