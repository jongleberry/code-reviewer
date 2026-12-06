/**
 * The model words of the `Harness:` header, read from the saved results so a `--score-only` run
 * never names the command's default for a run that used another model.
 */
export function modelLabel(saved: ReadonlyArray<string | null>): string {
  const names = [...new Set(saved.filter((name) => name !== null))]
  if (names.length === 0) return 'model not recorded'
  if (names.length === 1) return `model ${names[0]}`
  return `models ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** The `Harness:` line of `summary.md`; empty for a Claude run. */
export function harnessLines(
  ranOn: ReadonlyArray<string | undefined>,
  saved: ReadonlyArray<string | null>,
): string[] {
  if (ranOn.length === 0) return []
  return [
    `Harness: pillar agent on ${ranOn.join(', ')}, ${modelLabel(saved)}; the judge, selection and verifier stay on Claude. Cost and loaded skills are not reported, so these rows are not comparable with Claude rows.`,
  ]
}
