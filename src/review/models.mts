import type { Prices } from '../harness/pricing.mts'
import type { Exec } from './benchmark/exec.mts'
import { watchStep, type StepLimits, type StepWatch } from './step-watch.mts'
import {
  DEFAULT_MAX_WAIT_SECONDS,
  describeStepFailure,
  realRuntime,
  runStep,
  type StepRun,
  type StepRequest,
  type StepRuntime,
} from '../harness/runner.mts'
import type { Candidate } from '../harness/types.mts'
import { explorerModelFor } from './explorer-model.mts'
import { PILLARS } from './pillar-name.mts'
import type { Model } from './plan.mts'

export type { Candidate } from '../harness/types.mts'

export const TIERS = ['small', 'medium', 'large'] as const
export type Tier = (typeof TIERS)[number]

/** A step's setting: a tier name, or its own ordered fallback list. */
export type StepModel = Tier | Candidate[]

/** The `models` key as a config file sets it; every part is optional. */
export type ModelConfig = {
  webAccessBots?: string[]
  prices?: Prices
  tiers?: Partial<Record<Tier, Candidate[]>>
  steps?: Record<string, StepModel>
  retry?: { maxWaitSeconds: number }
}

/** What every step resolves against: the tiers, the steps that were set, and the wait budget. */
export type ModelPlan = {
  webAccessBots?: string[]
  prices?: Prices
  tiers: Record<Tier, Candidate[]>
  /** Only the steps something set; a step not here takes the default its call site passes. */
  steps: Record<string, StepModel>
  retry: { maxWaitSeconds: number }
}

export const DEFAULT_TIERS: Record<Tier, Candidate[]> = {
  small: [{ harness: 'claude', model: 'haiku' }],
  medium: [{ harness: 'claude', model: 'sonnet' }],
  large: [{ harness: 'claude', model: 'opus' }],
}

/** The tier each step runs on when nothing sets it. A docs-only review also runs its pillars on `small`. */
export const DEFAULT_STEPS: Record<string, Tier> = {
  select: 'small',
  learnings: 'small',
  pillars: 'medium',
  focus: 'medium',
  coverage: 'medium',
  followUp: 'medium',
  'pillar.history': 'small',
  verifier: 'medium',
  'verifier.light': 'medium',
  evidence: 'medium',
  replies: 'medium',
}

export const DEFAULT_MODEL_PLAN: ModelPlan = {
  tiers: DEFAULT_TIERS,
  steps: {},
  retry: { maxWaitSeconds: DEFAULT_MAX_WAIT_SECONDS },
}

/** Steps a config or `--model` may name: the fixed ones, and `pillar.<name>` for each pillar. */
export const STEP_NAMES: readonly string[] = [
  ...Object.keys(DEFAULT_STEPS),
  ...PILLARS.map((pillar) => `pillar.${pillar}`),
]

/** A step for a configured pillar: `pillar.` and its name. */
export const EXTRA_PILLAR_STEP = /^pillar\.[a-z][a-z0-9-]*$/u

/** Whether a config or `--model` may name `step`: a fixed step, or one for a configured pillar. */
export const isStepName = (step: string): boolean =>
  STEP_NAMES.includes(step) || (EXTRA_PILLAR_STEP.test(step) && step !== 'pillar.focus')

const DEFAULT_TIER_OF: Record<Model, Tier> = { haiku: 'small', sonnet: 'medium', opus: 'large' }

/** The tier a planned model name stands for; `plan.json` still records the model names. */
export const tierOfPlanned = (model: Model): Tier => DEFAULT_TIER_OF[model]

/**
 * The candidates for a step. `keys` run most specific first (`pillar.design`, then `pillars`); a
 * step nothing set runs on `fallback`'s tier.
 */
export function candidatesFor(
  plan: ModelPlan,
  keys: readonly string[],
  fallback: Tier,
): Candidate[] {
  const key = keys.find((name) => plan.steps[name] !== undefined)
  const setting = key === undefined ? fallback : (plan.steps[key] as StepModel)
  return typeof setting === 'string' ? plan.tiers[setting] : setting
}

/** The plan a config's `models` key gives, then the `--model` overrides, which win. */
export function resolveModelPlan(
  config: ModelConfig | undefined,
  overrides: Record<string, Candidate[]> = {},
): ModelPlan {
  return {
    ...(config?.webAccessBots && { webAccessBots: config.webAccessBots }),
    ...(config?.prices && { prices: config.prices }),
    tiers: { ...DEFAULT_TIERS, ...config?.tiers },
    steps: { ...config?.steps, ...overrides },
    retry: config?.retry ?? DEFAULT_MODEL_PLAN.retry,
  }
}

/** The keys a step looks up, most specific first: a pillar, and the requester-focus step, fall back to `pillars`. */
export const stepKeys = (step: string): string[] =>
  step.startsWith('pillar.') || step === 'focus' ? [step, 'pillars'] : [step]

/** Each step with the candidates the runner resolves it to, for `settings`. */
export function modelTable(plan: ModelPlan): Record<string, Candidate[]> {
  const steps = { ...DEFAULT_STEPS, ...plan.steps }
  return Object.fromEntries(
    Object.keys(steps).map((step) => [
      step,
      candidatesFor(plan, stepKeys(step), DEFAULT_STEPS[step] as Tier),
    ]),
  )
}

/** The plan, and the sleep and clock its waits use; tests replace the clock. */
export type StepModels = {
  plan: ModelPlan
  codexWeb?: StepRequest['codexWeb']
  clock?: Pick<StepRuntime, 'sleep' | 'now'>
  /** Progress lines and the cost ceiling of one review; steps run without them when absent. */
  watch?: StepWatch
  limits?: StepLimits
  /** Every host the review's configured references allow; each step's request carries them. */
  referenceDomains?: readonly string[]
}

export const DEFAULT_STEP_MODELS: StepModels = { plan: DEFAULT_MODEL_PLAN }

/** Runs one step on the candidates `keys` resolve to, falling back to `fallback`'s tier. */
export function runModelStep(
  models: StepModels,
  step: { keys: readonly string[]; fallback: Tier },
  asked: StepRequest,
  exec: Exec,
  stalls = new Set<Candidate>(),
): Promise<StepRun> {
  const timeoutMs =
    step.keys[0] === 'select' ? models.limits?.selectTimeoutMs : models.limits?.runTimeoutMs
  const stallTimeoutMs = step.keys[0] === 'select' ? undefined : models.limits?.stallTimeoutMs
  const codexFullStallTimeoutMs =
    step.keys[0] === 'select' ? undefined : models.limits?.codexFullStallTimeoutMs
  const hosts = models.referenceDomains ?? []
  const request = {
    explorerModel: explorerModelFor(models.plan),
    ...asked,
    ...(models.codexWeb && { codexWeb: models.codexWeb }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(codexFullStallTimeoutMs === undefined ? {} : { codexFullStallTimeoutMs }),
    ...(stallTimeoutMs === undefined ? {} : { stallTimeoutMs }),
    ...(hosts.length === 0 ? {} : { referenceDomains: hosts }),
  }
  const runtime = {
    ...realRuntime(models.plan.retry.maxWaitSeconds),
    ...models.clock,
    stalls,
    prices: models.plan.prices,
  }
  const candidates = candidatesFor(models.plan, step.keys, step.fallback).filter(
    (candidate) => !stalls.has(candidate),
  )
  // With only web candidates, keep the existing offline review available after recording the skips.
  const first = candidates[0]
  if (
    first &&
    asked.offlinePrompt &&
    asked.can.web.length &&
    models.codexWeb !== 'trusted' &&
    candidates.every((candidate) => candidate.harness === 'codex' && candidate.webAccess)
  ) {
    const offline = { ...first }
    delete offline.webAccess
    candidates.push(offline)
  }
  const { watch } = models
  if (watch === undefined || candidates.length === 0)
    return runStep(request, candidates, exec, runtime)
  return watchStep(
    watch,
    step.keys[0] as string,
    candidates[0] as Candidate,
    (onWait) => runStep(request, candidates, exec, { ...runtime, onWait }),
    describeStepFailure,
  )
}
