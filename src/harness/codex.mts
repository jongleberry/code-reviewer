import { pluginRoot } from '../plugin-root.mts'
import { codexUsage } from './codex-usage.mts'
import { modelOutput } from './transcript.mts'
import { gitConfigEnv } from './git-read.mts'
import { gitStep } from './git-step.mts'
import {
  symlinkSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import os, { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { isolationProbe, reviewProfile } from './codex-profile.mts'
import { inlineContext } from './codex-context.mts'
import { assertCodexCan, codexArgs } from './codex-args.mts'
import { dropOptionalNulls, strictSchema } from './codex-schema.mts'
import { codexTools, describeCodexFailure, readCodexAnswer } from './codex-output.mts'
import { commandIdleDetector } from './codex-stall.mts'
import { HungCommandsError, hungCommands } from './codex-hung.mts'
import type { FailureClass, Harness, HarnessResult, HarnessRun } from './types.mts'

const BINARY = 'codex'
// A usage limit resets in hours, longer than any wait budget, so the step moves to its next candidate.
const LIMIT_RETRY_SECONDS = 3600
const RATE_LIMITED = /\b(usage limit|rate.?limit(ed)?|too many requests|429)\b/iu
const AUTH = /\b(not logged in|unauthorized|401|invalid api key)\b/iu

/**
 * Run the model with read-only shell access under the same permission profile we probe.
 * The CLI itself needs its login and the output file. Neither is granted to its shell.
 */
export const harness: Harness = {
  name: 'codex',
  recordsReads: true,
  offline: true,
  sandboxedShell: true,
  assertCan: assertCodexCan,
  async run(request: HarnessRun, exec): Promise<HarnessResult> {
    assertCodexCan(request)
    using git = gitStep(request)
    const dir = mkdtempSync(join(tmpdir(), 'codex-step-'))
    try {
      const files = { schema: join(dir, 'schema.json'), lastMessage: join(dir, 'last.txt') }
      writeFileSync(files.schema, JSON.stringify(strictSchema(request.schema)))
      const { context, instructions, required } = inlineContext(request)
      const stdin =
        instructions.length > 0 ? [request.prompt, ...instructions].join('\n\n') : undefined
      // No-tools callers may use a shared temporary directory as cwd.
      const state = mkdtempSync(join(dir, request.can.files ? 'mise-' : 'empty-'))
      const view = request.can.files ? request : { cwd: state, addDirs: [] }
      const env: Record<string, string> = { ...request.env, ...gitConfigEnv }
      // Keep operator settings private and skip the denied .git read for info/exclude.
      env.RIPGREP_CONFIG_PATH = join(state, 'ripgreprc')
      writeFileSync(env.RIPGREP_CONFIG_PATH, '--no-ignore-exclude\n')
      if (git) {
        const home = join(dir, 'codex')
        mkdirSync(join(home, 'rules'), { recursive: true })
        const auth = join(process.env.CODEX_HOME ?? join(os.homedir(), '.codex'), 'auth.json')
        if (existsSync(auth)) symlinkSync(auth, join(home, 'auth.json'))
        writeFileSync(
          join(home, 'rules', 'review.rules'),
          'prefix_rule(pattern=[' + JSON.stringify(git.executable) + '], decision="allow")\n',
        )
        env.CODEX_HOME = home
      }
      const scratch: string[] = []
      if (request.can.files) {
        env.MISE_STATE_DIR = state
        scratch.push(state)
      }
      const executables: string[] = []
      if (request.can.files && os.platform() === 'linux') {
        const path = env.PATH ?? process.env.PATH ?? '/usr/bin:/bin'
        writeFileSync(
          join(dir, 'no-mistakes'),
          readFileSync(join(pluginRoot(), 'src/harness/codex-no-mistakes.sh')),
          { mode: 0o700 },
        )
        env.CODE_REVIEWER_ORIGINAL_PATH = path
        env.CODE_REVIEWER_CACHE_HOME = join(dir, 'cache')
        mkdirSync(env.CODE_REVIEWER_CACHE_HOME)
        scratch.push(env.CODE_REVIEWER_CACHE_HOME)
        executables.push(join(dir, 'no-mistakes'))
        env.PATH = `${dir}:${path}`
      }
      const { profile, launcher } = await reviewProfile(view, exec, scratch, executables)
      if (executables.length) env.CODE_REVIEWER_LAUNCHER = launcher ?? 'no-mistakes'
      const args = codexArgs(
        stdin === undefined ? request : { ...request, prompt: '-' },
        files,
        profile,
        git,
      )
      const stallTimeoutMs =
        request.effort && request.effort !== 'low'
          ? (request.codexFullStallTimeoutMs ?? request.stallTimeoutMs)
          : request.stallTimeoutMs
      await using probe = await isolationProbe(profile, files.schema)
      return await modelOutput(
        exec,
        request.label,
        BINARY,
        args,
        {
          // The parent can read the schema. A shell that can see it ignored the profile.
          checkArgs: probe.args,
          ...(stdin === undefined ? {} : { stdin }),
          ...(view.cwd === undefined ? {} : { cwd: view.cwd }),
          ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
          ...(stallTimeoutMs === undefined ? {} : { stallTimeoutMs }),
          // Codex prints reconnect notices while its response stream is dead. They are not progress.
          stderrResetsStall: false,
          ...(request.codexCommandIdleMs === undefined
            ? {}
            : {
                stallAfterCompleted: {
                  ms: request.codexCommandIdleMs,
                  completed: commandIdleDetector(),
                },
              }),
          keepStderr: true,
          env,
        },
        (stdout) => {
          const last = readLast(files.lastMessage)
          const usage = codexUsage(stdout, request.model)
          const answer = readCodexAnswer(stdout, last, request.label, usage)
          const hang = hungCommands(stdout)
          if (hang) throw new HungCommandsError(request.label, hang.hung, hang.started, usage)
          const structured = dropOptionalNulls(answer, request.schema)
          const cwd = view.cwd ?? process.cwd()
          const tools =
            request.transcript === true
              ? codexTools(stdout, {
                  cwd,
                  addDirs: view.addDirs ?? [],
                  context,
                })
              : { reads: [], searches: [] }
          return {
            readsConfined: true,
            structured,
            skills: [],
            ...(required.size > 0 &&
              !tools.reads.some((path) => required.has(resolve(cwd, path))) && {
                partialRules: true,
              }),
            ...tools,
            usage,
            reportedUsage: usage,
          }
        },
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
  describeFailure: describeCodexFailure,
  classifyFailure,
}

/** Classified from the failure's message alone: no real Codex error has been captured yet. */
function classifyFailure(error: unknown): FailureClass {
  // Its message holds counts, which could read as a status such as 429.
  if (error instanceof HungCommandsError) return { kind: 'other' }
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
