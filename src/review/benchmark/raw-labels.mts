import type { Options } from './score-options.mts'

/**
 * What a saved raw result records of its run, so scoring and `--record` can tell which arm and
 * experiment it was: the rules digest, plugin labels, model, selection and every experiment flag.
 */
export function rawLabels(
  options: Options,
  run: { rules: string; plugins: string[]; selected: string[] | undefined },
) {
  return {
    rules: run.rules,
    plugins: run.plugins,
    model: options.model,
    ...(options.loadsOnly === true ? { loadsOnly: true } : {}),
    ...(options.selectAllPillars === true ? { selectAll: true } : {}),
    ...(run.selected === undefined ? {} : { selected: run.selected }),
    ...(options.excerpts === undefined ? {} : { excerpts: options.excerpts }),
    ...(options.rules === undefined ? {} : { rulesDir: options.rules.dir }),
    ...(options.harness === undefined ? {} : { harness: options.harness }),
    ...(options.effort === undefined ? {} : { effort: options.effort }),
    ...(options.shell === undefined ? {} : { shell: options.shell }),
    ...(options.onlyPath === undefined ? {} : { onlyPath: options.onlyPath }),
  }
}
