type Bench = (args: string[]) => Promise<number>

/** Benchmarks loaded on first use, so the common commands do not import them. */
const LAZY_BENCHES: Record<string, () => Promise<Bench>> = {
  'bench-learnings': async () =>
    (await import('../review/benchmark/learnings-cli.mts')).runLearningsBenchCli,
  'bench-replies': async () =>
    (await import('../review/benchmark/replies-cli.mts')).runRepliesBenchCli,
  'bench-results': async () => (await import('../review/benchmark/results-cli.mts')).runResultsCli,
}

/** Runs the lazily loaded benchmark `subcommand` names; undefined when it names none. */
export async function runLazyBench(
  subcommand: string | undefined,
  args: string[],
): Promise<number | undefined> {
  const load = subcommand === undefined ? undefined : LAZY_BENCHES[subcommand]
  return load === undefined ? undefined : (await load())(args)
}
