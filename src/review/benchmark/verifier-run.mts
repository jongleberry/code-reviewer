import { runFixedModel } from '../../harness/runner.mts'
import { READ_ONLY, type HarnessRun } from '../../harness/types.mts'
import { SEVERITIES, type Finding } from '../finding.mts'
import { plantedPillars } from '../guard.mts'
import { PILLARS } from '../pillar-name.mts'
import { FLAGS_SCHEMA, type Flag } from '../flag.mts'
import { FRICTION_SCHEMA, type Friction } from '../friction.mts'
import { QUESTIONS_SCHEMA, type Question } from '../question.mts'
import type { EvalCase } from './cases.mts'
import type { Usage } from './usage.mts'
import { SKILL_READER } from '../run/pillar-capabilities.mts'
import { hasRulesIndex, relatedDocs, type Exec } from './snapshot.mts'
import { validateVerifierOutput } from './verifier-validate.mts'
import { buildVerifierPrompt } from './verifier-prompt.mts'
import { runBlockLines } from './run-blocks.mts'
import { CONTEXT_DIR } from './snapshot-context.mts'
import type { VerifierRun } from './verifier-input.mts'
import { withExtraPillars } from '../run/extra-pillar-schema.mts'
import { checkedImpact, withImpact } from '../run/impact-prompt.mts'
import type { Impact } from '../impact.mts'
import { withAnswers, type AnswerRules } from '../run/answers-prompt.mts'
import type { Answerable } from '../context/answerable.mts'
import { notesOf, type AnswerGrade } from './verifier-answers.mts'
import type { FollowUpGrade } from './followup-grade.mts'
import { gradeCall } from './verifier-call-grade.mts'
import {
  withFollowUps,
  type FollowUpQuestion,
  type FollowUpState,
} from '../run/follow-up-prompt.mts'
import { withFixedThreads, type FollowUpCase } from './followup-case.mts'
import { followUpBodyInputs } from './followup-prompt.mts'

export const VERIFIER_OUTPUT_SCHEMA = {
  type: 'object',
  required: ['summary', 'findings'],
  additionalProperties: false,
  properties: {
    summary: { type: 'string' },
    questions: QUESTIONS_SCHEMA,
    flags: FLAGS_SCHEMA,
    friction: FRICTION_SCHEMA,
    findings: {
      type: 'array',
      items: {
        type: 'object',
        required: ['pillar', 'severity', 'title', 'body', 'sources'],
        additionalProperties: false,
        properties: {
          pillar: { type: 'string', enum: [...PILLARS] },
          severity: { type: 'string', enum: [...SEVERITIES] },
          title: { type: 'string' },
          body: { type: 'string' },
          path: { type: 'string' },
          line: { type: 'integer', minimum: 1 },
          side: { type: 'string', enum: ['LEFT', 'RIGHT'] },
          startLine: { type: 'integer', minimum: 1 },
          fix: { type: 'string' },
          suggestion: { type: 'string' },
          prevent: { type: 'string' },
          preExisting: { type: 'boolean' },
          sources: { type: 'array', items: { type: 'integer', minimum: 0 } },
        },
      },
    },
  },
} as const

export type VerifierOutput = {
  summary: string
  findings: Finding[]
  questions: Question[]
  /** Concerns only a person can settle; absent when there are none. */
  flags?: Flag[]
  /** The change's kind; only for a case that declares `expectedImpact`. */
  impact?: Impact
  friction?: Friction[] // what the run reported about the reviewer; absent when nothing
  sources: number[][]
}

/** `skills` adds the Skill tool, so cited rule skills can be loaded; off for control runs. */
export function verifierRequest(
  prompt: string,
  model: string,
  maxTurns: number,
  skills = false,
  settings?: object,
  answerable?: readonly Answerable[],
  followUp?: FollowUpCase,
  /** Pillar names beyond the built-in ones that the findings carry; the guard step's, when planted. */
  extraPillars: readonly string[] = [],
  offerRound = false,
  /** Asks for the change's `impact`, as a full review does. */
  impact = false,
): HarnessRun {
  return {
    prompt,
    label: 'Verifier run',
    model,
    maxTurns,
    schema: withFixedThreads(
      withFollowUps(
        withAnswers(
          withExtraPillars(withImpact(VERIFIER_OUTPUT_SCHEMA, impact), extraPillars),
          answerable,
        ),
        offerRound,
      ),
      followUp,
    ),
    can: skills ? SKILL_READER : READ_ONLY,
    ...(answerable === undefined ? {} : { transcript: true }),
    ...(settings === undefined ? {} : { settings }),
  }
}

/** Runs the verifier once in the snapshot directory with read-only tools. */
export async function runVerifier(
  item: EvalCase,
  dir: string,
  findings: readonly Finding[],
  run: VerifierRun,
  exec: Exec,
  /** The installed rule skills an answer may cite; read only for a case that lists notes. */
  answerRules?: AnswerRules,
  rounds?: FollowUpState,
): Promise<{
  output: VerifierOutput
  usage: Usage
  answers?: AnswerGrade
  followUp?: FollowUpGrade
  followUps?: FollowUpQuestion[]
}> {
  const rules = hasRulesIndex(dir)
  const notes = notesOf(item)
  const docs = relatedDocs(dir)
  const prompt = buildVerifierPrompt(
    run.verifierPrompt,
    item,
    findings,
    rules,
    docs,
    notes,
    item.followUp,
    rounds,
    runBlockLines(dir, CONTEXT_DIR),
  )
  const asked = item.expectedImpact !== undefined
  const request = verifierRequest(
    prompt,
    run.model,
    run.maxTurns,
    rules,
    run.settings,
    notes,
    item.followUp,
    plantedPillars(findings),
    rounds?.open === true,
    asked,
  )
  const { structured, usage, skills } = await runFixedModel(
    { ...request, cwd: dir },
    exec,
    ...(run.harness === undefined
      ? []
      : [
          {
            harness: run.harness,
            ...(run.readsOutsideCheckout === true ? { readsOutsideCheckout: true as const } : {}),
          },
        ]),
  )
  const input = [...findings, ...followUpBodyInputs(item.followUp)]
  const output: VerifierOutput = {
    ...validateVerifierOutput(structured, input.length),
    ...checkedImpact((structured as { impact?: unknown }).impact, asked),
  }
  return {
    output,
    usage,
    ...gradeCall(item, structured, { first: findings.length, input: input.length }, output, {
      skills,
      answerRules,
      rounds,
    }),
  }
}
