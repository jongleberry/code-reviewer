import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { StepAnalysis, StepRequest } from '../../harness/runner.mts'
import { EFFORT, type RuleSkillFile } from '../../harness/types.mts'
import type { Exec } from '../benchmark/exec.mts'
import type { Effort } from '../finding.mts'
import type { Pillar } from '../pillar-name.mts'
import {
  DEFAULT_STEP_MODELS,
  candidatesFor,
  stepKeys,
  tierOfPlanned,
  type StepModels,
} from '../models.mts'
import type { Model } from '../plan.mts'
import { WEB_PILLARS, pillarCapabilities } from './pillar-capabilities.mts'
import type { ExtraPillarConfig } from '../rules/pillars-parse.mts'
import { ruleSkillPrompt } from './stage-skills.mts'
import { buildExtraPillarPrompt } from './extra-pillar-prompt.mts'
import { buildPillarRunPrompt, forcedSkills, pillarSystem, type RunDir } from './pillar-prompt.mts'
import type { RunText } from './run-text.mts'
import { referenceDomains, referencesBlock, type WebReferences } from './references-prompt.mts'
import { attemptPillar } from './pillar-attempts.mts'
import { passName } from './pillar-samples.mts'
import { delay, pool } from './pool.mts'
import { parsePillarOutput } from './pillar-output.mts'
import { PILLAR_OUTPUT_SCHEMA } from './pillar-schema.mts'
import { REVIEW_MAX_TURNS, RUN_TIMEOUT_MS, type PillarResult } from './types.mts'

/**
 * How long a pillar waits for the first pillar with its tool grant to start before it does. That
 * pillar's request writes the contract to the prompt cache within about two seconds (measured:
 * followers that start 2, 4 and 6 seconds after a leader still read it), and the pillars run for
 * minutes, so the wait costs little. Started together, every pillar writes it for itself.
 */
export const PILLAR_STAGGER_MS = 3_000

export type PillarsInput = {
  pillars: readonly { pillar: Pillar; model: Model }[]
  tree: string
  run: RunDir
  mode: 'light' | 'full'
  effort?: Effort
  jobs: number
  contract: string
  /** The fixed sentences of the prompt, from the pillars directory's `_run.md`. */
  runText: RunText
  /** The text of a built-in pillar's prompt file. */
  readPillar(pillar: Pillar): string
  /** The configured pillars; one of them is built from its config, not read from a file. */
  extra?: readonly ExtraPillarConfig[]
  skills: readonly string[]
  repositoryRulesIncomplete?: true | undefined
  skillFiles?: readonly RuleSkillFile[] | undefined
  settings?: object
  /** The harness and model of each pillar; the default tiers when absent. */
  models?: StepModels
  /** Read-only analysis tools every pillar may run; none when absent. */
  analysis?: StepAnalysis | undefined
  /** Web references; only the correctness and security pillars get them. */
  web?: WebReferences
  /** The built context file the pillars may read; absent when none was built. */
  contextFile?: string | undefined
  /**
   * How long the pillars that share a prompt-cache prefix with an earlier one wait after it starts,
   * so its request has written the prefix by the time theirs reads it; none when absent.
   */
  staggerMs?: number | undefined
  exec: Exec
}

/** The web references a pillar may use: only the correctness and security pillars get any. */
function webOf(input: PillarsInput, pillar: Pillar): WebReferences | undefined {
  return WEB_PILLARS.includes(pillar) ? input.web : undefined
}

/**
 * The harness and model a pillar's first attempt runs on, resolved as `runOne` does: a `--model`
 * or config override wins over the planned model.
 */
function firstCandidate(input: PillarsInput, { pillar, model }: { pillar: Pillar; model: Model }) {
  const plan = (input.models ?? DEFAULT_STEP_MODELS).plan
  return candidatesFor(plan, stepKeys(`pillar.${pillar}`), tierOfPlanned(model))[0]
}

/** What a pillar's request starts with, one string: it shares a prompt-cache prefix only with an equal one. */
function prefixKey(input: PillarsInput, entry: { pillar: Pillar; model: Model }): string {
  const { pillar } = entry
  const first = firstCandidate(input, entry)
  return `${first?.harness}:${first?.model}:${JSON.stringify(pillarCapabilities(pillar, true, referenceDomains(webOf(input, pillar))))}`
}

async function runOne(
  input: PillarsInput,
  { pillar, model }: { pillar: Pillar; model: Model },
): Promise<PillarResult> {
  const web = webOf(input, pillar)
  const common = {
    run: input.run,
    contextFile: input.contextFile,
  }
  const configured = input.extra?.find((entry) => entry.name === pillar)
  const text = configured === undefined ? input.readPillar(pillar) : ''
  const prompt = (references?: WebReferences) =>
    configured === undefined
      ? buildPillarRunPrompt({
          ...common,
          text: input.runText,
          skills: forcedSkills(pillar, input.skills),
          pillarText: [text, ...referencesBlock(references)].join('\n\n'),
        })
      : buildExtraPillarPrompt(configured, { ...common, text: input.runText, skills: [] })
  const request: StepRequest = {
    ...ruleSkillPrompt(input.run.out),
    ...(pillar === 'rules' && {
      rules: {
        out: input.run.out,
        repositoryRulesIncomplete: input.repositoryRulesIncomplete,
        skills: input.skillFiles ?? [],
        selected: input.skills.length,
      },
    }),
    prompt: prompt(web),
    offlinePrompt: prompt,
    system: pillarSystem(input.contract),
    label: 'Pillar run',
    maxTurns: REVIEW_MAX_TURNS,
    schema: PILLAR_OUTPUT_SCHEMA,
    can: pillarCapabilities(pillar, true, referenceDomains(web)),
    cwd: input.tree,
    timeoutMs: RUN_TIMEOUT_MS,
    effort: EFFORT[input.mode],
    contextFile: input.contextFile,
    addDirs: [input.run.out],
    transcript: true,
    // A configured pillar runs with the same read-only tools as a built-in one, no shell.
    analysis: configured === undefined ? input.analysis : undefined,
    ...(input.settings === undefined ? {} : { settings: input.settings }),
  }
  const { result } = await attemptPillar({
    pillar,
    model,
    step: { keys: stepKeys(`pillar.${pillar}`), fallback: tierOfPlanned(model) },
    request,
    models: input.models,
    exec: input.exec,
    parse: (run) => parsePillarOutput(run, pillar),
  })
  return result
}

/** Runs the planned pillars, at most `jobs` at once, and saves each to `pillars/<pillar>.json`. */
export async function runPillars(input: PillarsInput): Promise<PillarResult[]> {
  const dir = join(input.run.out, 'pillars')
  mkdirSync(dir, { recursive: true })
  // A reused run directory is readable by both the passes and the verifier.
  for (const name of readdirSync(dir)) {
    if (/^correctness(?:\.\d+)?\.json$/.test(name)) unlinkSync(join(dir, name))
  }
  const results: PillarResult[] = []
  // The first pillar of each prefix writes the contract to the prompt cache; the others wait for it.
  const written = new Map<string, Promise<void>>()
  const count = input.effort === 'high' ? (input.models?.plan.samples?.correctness ?? 1) : 1
  const passes = input.pillars.flatMap((entry) =>
    Array.from({ length: entry.pillar === 'correctness' ? count : 1 }, (_, index) => ({
      entry,
      sample: index + 1,
    })),
  )
  function save(result: PillarResult) {
    writeFileSync(join(dir, `${passName(result)}.json`), `${JSON.stringify(result, null, 2)}\n`)
  }
  await pool([...passes.entries()], input.jobs, async ([index, { entry, sample }]) => {
    const key = prefixKey(input, entry)
    const earlier = written.get(key)
    if (earlier === undefined) written.set(key, delay(input.staggerMs ?? 0))
    else await earlier
    const result = await runOne(input, entry)
    if (entry.pillar === 'correctness' && count > 1) results[index] = { ...result, sample }
    else {
      results[index] = result
      save(result)
    }
  })
  // Passes can read the run directory. Publish their answers only after all have finished.
  for (const result of results) if (result.sample !== undefined) save(result)
  return results
}
