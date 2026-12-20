import type { BenchEffort } from '../../harness/types.mts'
import type { ExcerptsMode } from '../context/types.mts'
import type { RulesOverride } from './rules-dir.mts'
import type { RulesGroupsMode } from './rules-groups-option.mts'

export type Options = {
  /** Set by `--excerpts`; scoring reads the arm from each saved result. */
  excerpts?: ExcerptsMode | undefined
  out: string
  prompts: string
  model: string
  maxTurns: number
  jobs: number
  scoreOnly: boolean
  judge: string | undefined
  noRules: boolean
  /** Run review's skill-selection step per case and tell each pillar which skills to load. */
  select: boolean
  /** With `--select`, tell every pillar to load the selected skills, not only `rules`. */
  selectAllPillars?: boolean
  /** `--out` of an earlier `--no-rules` run of the same cases, for the paired control. */
  baseline?: string | undefined
  /** Run each pillar on every selected case and report only the skills it loaded; no judge. */
  loadsOnly?: boolean
  /** The harness that ran the pillar agent; omitted for Claude. */
  harness?: string
  /** Set by `--reads-outside-checkout`. */
  readsOutsideCheckout?: boolean
  /** Set by `--shell`: command prefixes granted to the pillar agent on top of its own. */
  shell?: string[]
  /** Set by `--only-path`: the pillar agent is shown only the diff of these paths. */
  onlyPath?: string[]
  /** Set by `--rules-groups`: the `rules` pass runs once per group of the selected skills. */
  rulesGroups?: RulesGroupsMode
  /** Set by `--effort` when not the default `medium`. */
  effort?: BenchEffort
  /** Set by `--rules-dir`: the rule plugins this run loaded in place of the installed ones. */
  rules?: RulesOverride
}
