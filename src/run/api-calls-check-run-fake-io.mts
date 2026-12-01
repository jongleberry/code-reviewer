/** A check run as GitHub holds it. */
export type CheckRun = {
  id: number
  app: { slug: string }
  name: string
  html_url: string
  status: string
  conclusion: string | null
  details_url: string | null
  output: { title: string | null; summary: string | null }
}

/** The `-f key=value` fields of a write, by key. */
function formFields(args: string[]): Record<string, string> {
  return Object.fromEntries(
    args.flatMap((arg, at) => {
      const field = args[at - 1] === '-f' ? arg.indexOf('=') : -1
      return field === -1 ? [] : [[arg.slice(0, field), arg.slice(field + 1)]]
    }),
  )
}

/** What a create or update of a check run stores, so a later lookup reads the state back. */
export function storeCheckRun(run: CheckRun, args: string[]): void {
  const form = formFields(args)
  run.status = form.status ?? run.status
  run.conclusion = form.conclusion ?? run.conclusion
  run.details_url = form.details_url ?? run.details_url
  run.output = {
    title: form['output[title]'] ?? run.output.title,
    summary: form['output[summary]'] ?? run.output.summary,
  }
}
