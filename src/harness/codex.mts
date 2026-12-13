import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { inlineContext } from './codex-context.mts'
import { assertCodexCan, codexArgs } from './codex-args.mts'
import { dropOptionalNulls, strictSchema } from './codex-schema.mts'
import { codexTools, codexUsage, describeCodexFailure, readCodexAnswer } from './codex-output.mts'
import type { FailureClass, Harness, HarnessResult, HarnessRun } from './types.mts'

const BINARY = 'codex'
// A usage limit resets in hours, longer than any wait budget, so the step moves to its next candidate.
const LIMIT_RETRY_SECONDS = 3600
const RATE_LIMITED = /\b(usage limit|rate.?limit(ed)?|too many requests|429)\b/iu
const AUTH = /\b(not logged in|unauthorized|401|invalid api key)\b/iu

/**
 * Codex, run headless with `codex exec --json`. It runs read-only steps in its `read-only`
 * sandbox, with the user's config and rules not loaded and web search off. It accepts no-tools
 * steps with file reads available, refuses strict shell and web grants it cannot confine, and ignores `explorer`, `skills`,
 * `settings`, `transcript`, `addDirs` (the sandbox already reads them) and `maxTurns`. Run against
 * `codex-cli 0.171.0` on a small read-only step; no real failure has been captured.
 */
export const harness: Harness = {
  name: 'codex',
  recordsReads: true,
  offline: true,
  sandboxedShell: true,
  assertCan: assertCodexCan,
  async run(request: HarnessRun, exec): Promise<HarnessResult> {
    assertCodexCan(request)
    const dir = mkdtempSync(join(tmpdir(), 'codex-step-'))
    try {
      const files = { schema: join(dir, 'schema.json'), lastMessage: join(dir, 'last.txt') }
      writeFileSync(files.schema, JSON.stringify(strictSchema(request.schema)))
      const { context, instructions } = inlineContext(request)
      const stdin =
        instructions.length > 0 ? [request.prompt, ...instructions].join('\n\n') : undefined
      const args = codexArgs(stdin === undefined ? request : { ...request, prompt: '-' }, files)
      const stdout = await exec(BINARY, args, {
        ...(stdin === undefined ? {} : { stdin }),
        ...(request.cwd === undefined ? {} : { cwd: request.cwd }),
        ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
        // `codex exec --json` prints each event as it happens.
        ...(request.stallTimeoutMs === undefined ? {} : { stallTimeoutMs: request.stallTimeoutMs }),
        ...(request.env === undefined ? {} : { env: request.env }),
      })
      const last = readLast(files.lastMessage)
      const usage = codexUsage(stdout, request.model)
      const answer = readCodexAnswer(stdout, last, request.label, usage)
      const structured = dropOptionalNulls(answer, request.schema)
      const tools =
        request.transcript === true
          ? codexTools(stdout, {
              cwd: request.cwd ?? process.cwd(),
              addDirs: request.addDirs ?? [],
              context,
            })
          : { reads: [], searches: [] }
      return {
        structured,
        skills: [],
        ...(request.rules && {
          inlinedSkills: request.rules.skills
            .filter((skill) => context.some(({ path }) => path === skill.file))
            .map((skill) => skill.name),
        }),
        ...tools,
        usage,
        reportedUsage: usage,
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
  describeFailure: describeCodexFailure,
  classifyFailure,
}

/** Classified from the failure's message alone: no real Codex error has been captured yet. */
function classifyFailure(error: unknown): FailureClass {
  const message = error instanceof Error ? error.message : ''
  if (RATE_LIMITED.test(message)) {
    return { kind: 'rate_limited', retryAfterSeconds: LIMIT_RETRY_SECONDS }
  }
  if (AUTH.test(message)) return { kind: 'auth' }
  return { kind: 'other' }
}

function readLast(file: string): string {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}
