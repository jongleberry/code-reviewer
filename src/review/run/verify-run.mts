import { EFFORT } from '../../harness/types.mts'
import { describeStepFailure, StepFailure, type StepRan } from '../../harness/runner.mts'
import type { Exec } from '../benchmark/exec.mts'
import { DEFAULT_STEP_MODELS, runModelStep, tierOfPlanned, type StepModels } from '../models.mts'
import type { Model } from '../plan.mts'
import { keepUnanswered } from './body-carry.mts'
import { keepBlockingAgainstLearnings, withLearnings } from './learnings-verify.mts'
import { readOwnChangeLines } from '../own-change-prepare.mts'
import { keepChangedCode } from './since-filter.mts'
import { ruleSkillPrompt } from './stage-skills.mts'
import { keepFallback, saveFailedSteps } from './failed-steps.mts'
import { withExtraPillars } from './extra-pillar-schema.mts'
import { verifierCapabilities } from './pillar-capabilities.mts'
import { referenceDomains } from './references-prompt.mts'
import { proposalSchema } from './learnings-write.mts'
import { withRaisedBy } from './restate-prompt.mts'
import { checkedAnswers, withAnswers, type AnswerRules } from './answers-prompt.mts'
import { checkedImpact, withImpact } from './impact-prompt.mts'
import { checkedFollowUps, withFollowUps, type FollowUpAsked } from './follow-up-prompt.mts'
import { withSplitProposal } from './split-prompt.mts'
import { withRegressionPrevent } from './regression-prompt.mts'
import { REVIEW_MAX_TURNS, RUN_TIMEOUT_MS } from './types.mts'
import { REVIEW_VERIFIER_SCHEMA, buildVerifierRunPrompt, type VerifierInput } from './verify.mts'
import { parseReviewVerifier, type ReviewVerifierOutput } from './verify-output.mts'

/**
 * Runs the verifier once in the checkout with read-only tools and the Skill tool. `model` is the
 * planned model: it names the tier the verifier runs on unless the models config sets the step.
 */
export async function runReviewVerifier(
  input: VerifierInput,
  options: {
    previous?: StepRan | undefined
    model: Model
    /** Names of the configured pillars, so their findings pass the output schema. */
    extraPillars?: readonly string[]
    mode: 'light' | 'full'
    /** The installed rule skills an answer may cite; every answer with a rule is dropped without it. */
    answerRules?: AnswerRules
    tree: string
    /** The head the review is of; a follow-up reads what changed since its last review up to it. */
    headSha?: string
    settings?: object
    models?: StepModels
    exec: Exec
  },
): Promise<ReviewVerifierOutput & FollowUpAsked & { ran: StepRan }> {
  const schema = input.learningEvidence
    ? {
        ...REVIEW_VERIFIER_SCHEMA,
        properties: {
          ...REVIEW_VERIFIER_SCHEMA.properties,
          learningProposals: proposalSchema,
        },
      }
    : REVIEW_VERIFIER_SCHEMA
  const impact = options.mode === 'full'
  const open = input.followUps?.open === true
  const run = await runModelStep(
    options.models ?? DEFAULT_STEP_MODELS,
    {
      keys: [options.mode === 'light' ? 'verifier.light' : 'verifier'],
      fallback: tierOfPlanned(options.model),
    },
    {
      prompt: buildVerifierRunPrompt({ ...input, impact }),
      ...(input.web && {
        codexWebPrompt: () =>
          buildVerifierRunPrompt({
            ...input,
            impact,
            web: input.web && { ...input.web, shell: true },
          }),
      }),
      offlinePrompt: () => buildVerifierRunPrompt({ ...input, impact, web: undefined }),
      ...ruleSkillPrompt(input.run.out),
      label: 'Verifier run',
      maxTurns: REVIEW_MAX_TURNS,
      schema: withExtraPillars(
        withFollowUps(
          withLearnings(
            withAnswers(
              withRaisedBy(
                withSplitProposal(
                  withRegressionPrevent(withImpact(schema, impact), input.regression),
                  input.split,
                ),
                input.restate,
              ),
              input.answerable,
            ),
            input.learnings,
          ),
          open,
        ),
        options.extraPillars ?? [],
      ),
      can: verifierCapabilities(referenceDomains(input.web)),
      cwd: options.tree,
      timeoutMs: RUN_TIMEOUT_MS,
      effort: EFFORT[options.mode],
      contextFile: input.contextFile,
      addDirs: [input.run.out, input.references],
      transcript: true,
      analysis: input.analysis,
      ...(options.settings === undefined ? {} : { settings: options.settings }),
    },
    options.exec,
  ).catch((error: unknown) => {
    // The review fails with the verifier, and no report is written to carry this step's `ran`.
    saveFailedSteps(input.run.out, [
      { step: 'verifier', ran: keepFallback(options.previous, describeStepFailure(error).ran) },
    ])
    throw error
  })
  const ran = keepFallback(options.previous, run.ran)
  const parsed = (() => {
    try {
      return parseReviewVerifier(
        run,
        input.findings.length,
        input.threads,
        input.restate,
        input.regression,
        input.split,
      )
    } catch (error) {
      saveFailedSteps(input.run.out, [{ step: 'verifier', ran }])
      // The answer was billed: the failure keeps what it cost, so the failed review's row does too.
      throw new StepFailure(describeStepFailure(error).message, run.usage, run.ran, error)
    }
  })()
  const output = {
    ...parsed,
    ...(input.learningEvidence
      ? { learningProposals: (run.structured as { learningProposals?: unknown }).learningProposals }
      : {}),
    ...checkedImpact((run.structured as { impact?: unknown }).impact, impact),
    ...answersOf(run, input, options.answerRules),
    ...(open
      ? { followUps: checkedFollowUps((run.structured as { followUps?: unknown }).followUps, open) }
      : {}),
    ran,
  }
  // A body finding the verifier said nothing about stays as it was posted.
  const kept = keepUnanswered(
    keepBlockingAgainstLearnings(output, run.structured, input.findings, input.learnings),
    input.bodyFindings,
    input.findings,
  )
  // The carried findings follow the pillars' own in the input.
  const pillarCount = Math.min(
    input.findings.length,
    input.earlier?.first ?? Infinity,
    input.bodyFindings?.first ?? Infinity,
  )
  return keepChangedCode(kept, {
    exec: options.exec,
    tree: options.tree,
    sinceSha: input.run.sinceSha,
    headSha: options.headSha,
    pillarCount,
    ...(input.run.sinceRewritten === true ? { ownChange: readOwnChangeLines(input.run.out) } : {}),
  })
}

/** The checked answers of a run that listed notes to answer; nothing for any other run. */
function answersOf(
  run: { structured: unknown; skills: string[] },
  input: VerifierInput,
  rules: AnswerRules | undefined,
): Pick<ReviewVerifierOutput, 'answers' | 'answerWarnings'> {
  if (input.answerable === undefined || input.answerable.length === 0) return {}
  const raw = (run.structured as { answers?: unknown }).answers
  const none = { texts: new Map<string, string>(), selected: [] }
  const { answers, warnings } = checkedAnswers(raw, input.answerable, rules ?? none, run.skills)
  return { answers, answerWarnings: warnings }
}
