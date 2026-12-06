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
 * The text of `follow-up.md` when rounds are offered, read before any model call or file write so
 * a missing file stops the command naming it. Undefined at 0, and when scoring only: `--score-only` makes no call, and the prompt text only keys a resume, which scoring never compares.
 */
function readFollowUpPrompt(
  rounds: number,
  prompts: string | undefined,
  readFile: (path: string) => string,
): string | undefined {
  if (rounds === 0 || prompts === undefined) return undefined
  const path = `${prompts}/follow-up.md`
  try {
    return readFile(path)
  } catch {
    throw new Error(`--follow-up-rounds needs ${path}, which could not be read.`)
  }
}

/**
 * The part of the verifier run that offers follow-up rounds: the limit and the text of
 * `follow-up.md`, so an edit to the prompt changes the resume key. Empty at 0, which keeps the key
 * of a run without rounds.
 */
export function followUpRun(
  rounds: number,
  prompt: string | undefined,
): { followUpRounds?: number; followUpPrompt?: string } {
  return prompt === undefined ? {} : { followUpRounds: rounds, followUpPrompt: prompt }
}

/** The rounds limit and the text of `follow-up.md` it needs, both read before any work starts. */
export function followUpOptions(
  values: Parameters<typeof followUpRounds>[0] & {
    prompts?: string | undefined
    'score-only'?: boolean | undefined
  },
  readFile: (path: string) => string,
): { followUpRounds: number; followUpPrompt: string | undefined } {
  const rounds = followUpRounds(values)
  return {
    followUpRounds: rounds,
    followUpPrompt: readFollowUpPrompt(
      rounds,
      values['score-only'] === true ? undefined : values.prompts,
      readFile,
    ),
  }
}
