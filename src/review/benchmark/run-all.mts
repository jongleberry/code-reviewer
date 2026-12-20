import { join } from 'node:path'

import { failedCommands } from '../../harness/failure-commands.mts'
import { describeStepFailure } from '../../harness/runner.mts'
import { COVERAGE_MAX_TURNS, COVERAGE_PILLAR } from '../coverage.mts'
import type { Pillar } from '../pillar-name.mts'
import { assertInstalledCaseSkills } from './case-skills.mts'
import { readContract } from './contract-text.mts'
import { caseSelector } from './case-selection.mts'
import type { EvalCase } from './cases.mts'
import { benchCases } from './loads-only.mts'
import type { PillarBenchDeps } from './cli.mts'
import type { ReviewedFile } from '../run/coverage-files.mts'
import { pool } from '../run/pool.mts'
import { coverageFilesFor, coverageGroups, patchesOf, runCoverageGroups } from './coverage-case.mts'
import { excerptWriter } from './excerpts.mts'
import type { RawResult } from './judge-all.mts'
import { benchPlugins } from './plugin-settings.mts'
import { runPillar } from './runner.mts'
import { parseRunText, RUN_TEXT_FILE } from '../run/run-text.mts'
import type { Options } from './score-all.mts'
import { NO_RULES } from './rules.mts'
import type { RulesGroupsMode } from './rules-groups-option.mts'
import { planRulesGroups, repositoryOnly, runRulesGroups } from './rules-groups.mts'
import type { Snapshot } from './snapshot.mts'

/** Prepares every case once, then runs each pillar over its cases and saves the raw results. */
export async function runAll(
  cases: EvalCase[],
  pillars: Pillar[],
  options: Options,
  deps: PillarBenchDeps,
): Promise<void> {
  const rawPath = (pillar: Pillar, id: string) => join(options.out, 'raw', pillar, `${id}.json`)
  if (options.scoreOnly) return
  // A prompts directory without its `_run.md` stops the run before any snapshot or model call.
  const runTextPath = join(options.prompts, RUN_TEXT_FILE)
  const runText = parseRunText(deps.readFile(runTextPath), runTextPath)
  const {
    labels: plugins,
    settings,
    installs,
  } = await benchPlugins(deps.exec, deps.cwd(), !options.noRules, (line) => deps.log(line))
  const snapshots = new Map<string, Snapshot>()
  const covering = new Map<string, ReviewedFile[][]>()
  const digests = new Map<string, string>()
  // `--select` adds review's skill-selection step, so a pillar is told which skills to load.
  const select =
    options.select && !options.noRules
      ? await caseSelector(options.out, settings, deps, deps.selection)
      : undefined
  const selected = new Map<string, string[]>()
  const writeExcerpts =
    options.excerpts === undefined ? undefined : await excerptWriter(options.excerpts, deps)
  const items = new Set(pillars.flatMap((pillar) => benchCases(cases, pillar, options.loadsOnly)))
  assertInstalledCaseSkills([...items], options.noRules ? undefined : installs)
  // Every snapshot is prepared before any model call, so a case `--only-path` cannot serve stops the run first.
  for (const item of items) {
    deps.log(`snapshot ${item.id}`)
    snapshots.set(
      item.id,
      await deps.prepare(
        item,
        join(options.out, 'cache'),
        join(options.out, 'work'),
        deps.exec,
        options.onlyPath,
        options.harness ?? 'claude',
      ),
    )
    // The coverage step is handed the files the case names; a path the diff lacks stops the run here.
    if (pillars.includes(COVERAGE_PILLAR) && item.coverageFiles !== undefined)
      covering.set(
        item.id,
        coverageGroups(coverageFilesFor(item, (snapshots.get(item.id) as Snapshot).diff)),
      )
  }
  for (const item of items) {
    const snapshot = snapshots.get(item.id) as Snapshot
    // The digest keys a saved raw result to the rules it saw; control runs record `none`.
    digests.set(item.id, options.noRules ? NO_RULES : await deps.stageRules(item, snapshot))
    if (select !== undefined) {
      const chosen = await select(item, snapshot)
      selected.set(item.id, chosen)
      await writeExcerpts?.(snapshot.dir, chosen)
    }
  }
  const contract = readContract(options.prompts, deps)
  const tasks = pillars.flatMap((pillar) => {
    const pillarPrompt = deps.readFile(join(options.prompts, `${pillar}.md`))
    return benchCases(cases, pillar, options.loadsOnly).map((item) => ({
      pillar,
      pillarPrompt,
      item,
    }))
  })
  await pool(tasks, options.jobs, async ({ pillar, pillarPrompt, item }) => {
    deps.log(`run ${pillar} ${item.id}`)
    const dir = (snapshots.get(item.id) as Snapshot).dir
    const chosen = selected.get(item.id)
    const seen = {
      rules: digests.get(item.id) as string,
      plugins,
      model: options.model,
      ...(options.loadsOnly === true ? { loadsOnly: true } : {}),
      ...(options.selectAllPillars === true ? { selectAll: true } : {}),
      ...(chosen === undefined ? {} : { selected: chosen }),
      ...(options.excerpts === undefined ? {} : { excerpts: options.excerpts }),
    }
    const ranOn = {
      ...(options.harness === undefined ? {} : { harness: options.harness }),
      ...(options.effort === undefined ? {} : { effort: options.effort }),
      ...(options.shell === undefined ? {} : { shell: options.shell }),
      ...(options.onlyPath === undefined ? {} : { onlyPath: options.onlyPath }),
    }
    // Only the `rules` pass is split; its groups are known before the run, so a failed run records them too.
    const split =
      pillar === 'rules' && options.rulesGroups !== undefined
        ? await planRulesGroups(
            options.rulesGroups,
            chosen as string[],
            { cwd: dir, label: item.id, settings },
            deps,
          )
        : undefined
    const grouped =
      split === undefined
        ? {}
        : { rulesGroups: options.rulesGroups as RulesGroupsMode, groups: split.groups }
    let result: RawResult
    try {
      // The coverage step has its own turn cap, which `--max-turns` does not change.
      const { model } = options
      const maxTurns = pillar === COVERAGE_PILLAR ? COVERAGE_MAX_TURNS : options.maxTurns
      const run = {
        pillar,
        pillarPrompt,
        runText,
        ...(contract === '' ? {} : { system: contract }),
        model,
        maxTurns,
        skills: !options.noRules,
        ...(options.harness === undefined ? {} : { harness: options.harness }),
        ...(options.effort === undefined ? {} : { effort: options.effort }),
        ...(options.readsOutsideCheckout === true ? { readsOutsideCheckout: true } : {}),
        ...(options.shell === undefined ? {} : { shell: options.shell }),
        ...(options.excerpts === undefined ? {} : { excerpts: options.excerpts }),
        ...(chosen === undefined ? {} : { selected: chosen }),
        ...(options.selectAllPillars === true ? { selectAllPillars: true } : {}),
        ...(settings === undefined ? {} : { settings }),
      }
      const runOne = (call: typeof run) => runPillar(item, dir, call, deps.exec)
      const { findings, friction, skills, reads, searches, commands, usage } =
        split !== undefined
          ? await runRulesGroups(split.groups, split.usage, (selected, repoOnly) =>
              // The repository-only group has no Skill tool or excerpts, so no plugin rule reaches it.
              runOne(repoOnly ? repositoryOnly({ ...run, selected }) : { ...run, selected }),
            )
          : pillar === COVERAGE_PILLAR
            ? // The coverage step's prompt is the file's text and the files of each group the case hands it, as the live step builds it.
              await runCoverageGroups(
                pillarPrompt,
                covering.get(item.id) as ReviewedFile[][],
                (text) => runOne({ ...run, pillarPrompt: text }),
              )
            : await runOne(run)
      result = {
        findings,
        skills,
        reads,
        searches,
        ...(commands === undefined ? {} : { commands }),
        ...(friction === undefined || friction.length === 0 ? {} : { friction }),
        skillTool: !options.noRules,
        ...(pillar === COVERAGE_PILLAR
          ? { patches: patchesOf((covering.get(item.id) as ReviewedFile[][]).flat()) }
          : {}),
        usage,
        ...seen,
        ...ranOn,
        ...grouped,
      }
    } catch (error) {
      const { message, usage } = describeStepFailure(error)
      const commands = failedCommands(error)
      result = {
        error: message,
        ...(usage === null ? {} : { usage }),
        ...(commands.length === 0 ? {} : { commands }),
        ...seen,
        ...ranOn,
        ...grouped,
      }
    }
    deps.writeFile(rawPath(pillar, item.id), `${JSON.stringify(result, null, 2)}\n`)
  })
}
