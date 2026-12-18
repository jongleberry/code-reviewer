export const RULES_GROUPS_MODES = ['source', 'plugin', 'haiku', 'skill'] as const
export type RulesGroupsMode = (typeof RULES_GROUPS_MODES)[number]

/** How one case's `rules` run was split, as the raw result records it. */
export type RulesGroupsRecord = { rulesGroups: RulesGroupsMode; groups: string[][] }

/**
 * Checks `bench --rules-groups` before any work; undefined when the flag is not given. It splits
 * the skills `--select` chose, so it needs `--select` and cannot run without rules.
 */
export function parseRulesGroups(values: {
  'rules-groups'?: string
  select?: boolean
  'no-rules'?: boolean
  'loads-only'?: boolean
  excerpts?: string
}): RulesGroupsMode | undefined {
  const given = values['rules-groups']
  if (given === undefined) return undefined
  const mode = RULES_GROUPS_MODES.find((candidate) => candidate === given)
  if (mode === undefined)
    throw new Error(
      `bench --rules-groups: unknown mode "${given}"; use one of ${RULES_GROUPS_MODES.join(', ')}.`,
    )
  if (values.select !== true) throw new Error('bench --rules-groups needs --select.')
  if (values['no-rules'] === true)
    throw new Error('bench --rules-groups cannot be combined with --no-rules.')
  if (values['loads-only'] === true)
    throw new Error(
      'bench --rules-groups cannot be used with --loads-only: its report has no rules-groups label.',
    )
  if (values.excerpts !== undefined)
    throw new Error(
      'bench --rules-groups cannot be combined with --excerpts: the excerpts cover the whole selection, not one group.',
    )
  return mode
}

/**
 * The mode to label the `rules` pillar with: the flag, else what the saved results record, for
 * `--score-only`. Saved results that do not all record the same mode are not one arm, and a flag
 * that differs from what they record would mislabel them, so both are refused.
 */
export function savedRulesGroups(
  flag: RulesGroupsMode | undefined,
  saved: ReadonlyArray<RulesGroupsMode | null>,
): RulesGroupsMode | undefined {
  const modes = new Set(saved.map((mode) => mode ?? 'none'))
  if (modes.size > 1)
    throw new Error(
      `bench: the saved results were run with different --rules-groups modes (${[...modes].join(', ')}), so they are not one arm. Score them in separate --out directories.`,
    )
  const found = saved[0] ?? undefined
  if (flag !== undefined && saved.length > 0 && found !== flag)
    throw new Error(
      `bench --rules-groups ${flag}: the saved results were run ${found === undefined ? 'without --rules-groups' : `with --rules-groups ${found}`}. Score them in a separate --out directory.`,
    )
  return flag ?? found
}

/** The summary.md line that stops an experiment row passing for a normal one. */
export function rulesGroupsNote(mode: RulesGroupsMode): string {
  return `Rules pass split by ${mode}: one run per group of the selected skills, merged into one result. This is an experiment, not what a review runs, so these rows are not comparable with normal rows.`
}

/**
 * The label a pillar's summary carries: only the `rules` pillar is split, and each case's groups
 * come from its saved result. Undefined for a pillar that was not split.
 */
export function rulesGroupsLabel(
  flag: RulesGroupsMode | undefined,
  saved: ReadonlyArray<{ caseId: string; record: RulesGroupsRecord | null }>,
): { rulesGroups: RulesGroupsMode; groups: Record<string, string[][]> } | undefined {
  const rulesGroups = savedRulesGroups(
    flag,
    saved.map(({ record }) => record?.rulesGroups ?? null),
  )
  if (rulesGroups === undefined) return undefined
  // Saved results that matched the mode all carry a record.
  const cases = saved.map(({ caseId, record }) => [caseId, (record as RulesGroupsRecord).groups])
  return { rulesGroups, groups: Object.fromEntries(cases) as Record<string, string[][]> }
}
