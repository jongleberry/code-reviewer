import { parseAnswers } from './answers-parse.mts'
import { parseCompletion } from './completion-parse.mts'
import { parseCoverage } from './coverage-parse.mts'
import { parseFollowUps } from './follow-ups-parse.mts'
import { parseRequestFocus } from './request-focus-parse.mts'
import { parseAnalysis } from './analysis-parse.mts'
import { parseEvidence } from './evidence-parse.mts'
import { parseLearnings } from './learnings-parse.mts'
import { parseLimits } from './limits-parse.mts'
import { machineOnly } from './machine-only.mts'
import { parseModels } from './models-parse.mts'
import { parseReferences } from './references-parse.mts'
import { parseRulePlugins } from './rule-plugins-parse.mts'
import { parseRun } from './run-parse.mts'
import { parseSwitch } from './settings-parse.mts'
import type { RepoConfig } from './config.mts'

type Json = Record<string, unknown>

type MachineKeys = Pick<
  RepoConfig,
  | 'trustRepoConfig'
  | 'evidence'
  | 'analysis'
  | 'references'
  | 'rulePlugins'
  | 'run'
  | 'models'
  | 'limits'
  | 'answers'
  | 'coverage'
  | 'completion'
  | 'followUps'
  | 'requestFocus'
  | 'learnings'
>

/**
 * The keys only machine files may set. In the reviewed repository's own file (`target`) each is
 * ignored with a problem naming the file. A `trusted` repository file (the machine config sets
 * `trustRepoConfig` for it) may also set `evidence`, `references` and `rulePlugins`, parsed as in a
 * machine file. A key left out of the result was absent or invalid.
 */
export function parseMachineKeys(
  fileScope: 'repo' | 'owner' | 'target' | 'trusted',
  raw: Json,
  file: string,
  problems: string[],
): MachineKeys {
  const scope = fileScope === 'trusted' ? 'target' : fileScope
  const grantScope = fileScope === 'trusted' ? 'repo' : fileScope
  const trustRepoConfig = machineOnly(
    scope,
    raw.trustRepoConfig,
    file,
    'trustRepoConfig',
    problems,
    {
      what: 'trustRepoConfig is',
      parse: parseSwitch,
    },
  )
  const evidence = machineOnly(grantScope, raw.evidence, file, 'evidence', problems, {
    what: 'evidence sources are',
    parse: parseEvidence,
  })
  const analysis = machineOnly(scope, raw.analysis, file, 'analysis', problems, {
    what: 'analysis tools are',
    parse: parseAnalysis,
  })
  const references = machineOnly(grantScope, raw.references, file, 'references', problems, {
    what: 'references are',
    parse: parseReferences,
  })
  const rulePlugins = machineOnly(grantScope, raw.rulePlugins, file, 'rulePlugins', problems, {
    what: 'rulePlugins is',
    parse: parseRulePlugins,
  })
  const run = machineOnly(scope, raw.run, file, 'run', problems, {
    what: 'run settings are',
    parse: parseRun,
  })
  const models = machineOnly(scope, raw.models, file, 'models', problems, {
    what: 'models is',
    parse: parseModels,
  })
  const limits = machineOnly(scope, raw.limits, file, 'limits', problems, {
    what: 'limits is',
    parse: parseLimits,
  })
  const answers = machineOnly(scope, raw.answers, file, 'answers', problems, {
    what: 'answers is',
    parse: parseAnswers,
  })
  const coverage = machineOnly(scope, raw.coverage, file, 'coverage', problems, {
    what: 'coverage is',
    parse: parseCoverage,
  })
  const completion = machineOnly(scope, raw.completion, file, 'completion', problems, {
    what: 'completion is',
    parse: parseCompletion,
  })
  const followUps = machineOnly(scope, raw.followUps, file, 'followUps', problems, {
    what: 'followUps is',
    parse: parseFollowUps,
  })
  const requestFocus = machineOnly(scope, raw.requestFocus, file, 'requestFocus', problems, {
    what: 'requestFocus is',
    parse: parseRequestFocus,
  })
  const learnings = machineOnly(scope, raw.learnings, file, 'learnings', problems, {
    what: 'learnings is',
    parse: parseLearnings,
  })
  return {
    ...(trustRepoConfig === undefined ? {} : { trustRepoConfig }),
    ...(evidence === undefined ? {} : { evidence }),
    ...(analysis === undefined ? {} : { analysis }),
    ...(references === undefined ? {} : { references }),
    ...(rulePlugins === undefined ? {} : { rulePlugins }),
    ...(run === undefined ? {} : { run }),
    ...(models === undefined ? {} : { models }),
    ...(limits === undefined ? {} : { limits }),
    ...(answers === undefined ? {} : { answers }),
    ...(coverage === undefined ? {} : { coverage }),
    ...(completion === undefined ? {} : { completion }),
    ...(followUps === undefined ? {} : { followUps }),
    ...(requestFocus === undefined ? {} : { requestFocus }),
    ...(learnings === undefined ? {} : { learnings }),
  }
}
