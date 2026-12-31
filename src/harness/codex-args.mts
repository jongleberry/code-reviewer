import type { GitStep } from './git-step.mts'
import { HarnessRefusal } from './refusal.mts'
import type { HarnessRun } from './types.mts'

/**
 * Throws before anything runs when the step needs what Codex cannot confine. Codex reads files
 * through its one shell tool, so it cannot offer "no tools", nor allow only some shell prefixes
 * or web hosts. Keep the machine opt-in while the new read profile is evaluated.
 */
export function assertCodexCan(request: HarnessRun): void {
  if (request.readsOutsideCheckout !== true) {
    throw new HarnessRefusal(`codex cannot confine: reads outside the checkout (${request.label})`)
  }
  if (request.can.shell.length > 0 && !request.can.readOnlyShell) {
    throw new HarnessRefusal(`codex cannot confine: shell prefixes (${request.label})`)
  }
  if (request.can.web.length > 0) {
    throw new HarnessRefusal(`codex cannot confine: web hosts (${request.label})`)
  }
}

/**
 * The limit for one command and for a `functions.exec` result, which holds every command its call
 * ran. A lower command limit would cut a read of several files that the result had room for.
 */
export const OUTPUT_TOKENS = 100_000
/** What one result holds in bytes, at Codex's four bytes per token. Past it, input counts as cut. */
export const OUTPUT_BYTES = OUTPUT_TOKENS * 4
/** A part of a file too large for one result. Dense text can take fewer than four bytes a token. */
const PART_BYTES = 200_000
const OUTPUT_INSTRUCTIONS = [
  `For each command, set max_output_tokens to ${OUTPUT_TOKENS} on exec_command and write_stdin.`,
  `When using functions.exec, start each call with // @exec: {"max_output_tokens":${OUTPUT_TOKENS}} on its own line.`,
  `One result holds ${OUTPUT_BYTES} bytes, all the commands of its call together; the rest is cut, and a cut read of staged input holds the review.`,
  `Read indexes, rule files, rule skills and diff patches in separate calls that each stay under that, checking sizes with \`wc -c\` first.`,
  `Read a larger file in parts of at most ${PART_BYTES} bytes, one part per call: \`tail -c +<first byte> <file> | head -c ${PART_BYTES}\`.`,
].join(' ')

// The prefix rule in `codex.mts` lifts the sandbox only when every command of a call matches it,
// and a script with shell expansion or control flow is one unmatched command.
const GIT_ACCESS =
  'Codex runs that path outside the sandbox only when every command in the call is that path with literal arguments (a single-quoted string is literal; a double-quoted one with `$` or a backtick is not). A loop, redirect, variable, substitution, an unquoted `(`, `*`, `?`, `[`, `{`, `~`, `^`, `#` or backslash, or any other program such as `cd`, `node` or `head` keeps the whole call inside the sandbox, where the path does not exist: it prints `No such file or directory`.'

/** Where `codex exec` reads the schema from and writes the final message to. */
export type CodexFiles = { schema: string; lastMessage: string }

/**
 * Use the probed profile for every step. Codex's `--add-dir` would grant write access.
 * The prompt follows `--` so one that starts with a dash is not read as a flag.
 */
export function codexArgs(
  request: HarnessRun,
  files: CodexFiles,
  profile: string[],
  git?: GitStep,
): string[] {
  return [
    'exec',
    '-m',
    request.model,
    ...profile,
    '--json',
    '--ephemeral',
    '--ignore-user-config',
    ...(git ? [] : ['--ignore-rules']),
    '--skip-git-repo-check',
    // `--ignore-user-config` still lists every installed plugin's skills (and their cache paths)
    // to the model, which then reads them instead of the staged rule skills.
    '--disable',
    'plugins',
    '-c',
    'skills.bundled.enabled=false',
    '--output-schema',
    files.schema,
    '-o',
    files.lastMessage,
    '-c',
    'web_search="disabled"',
    '-c',
    'project_doc_max_bytes=0',
    // Keep the inherited PATH but skip mise activation in login profiles and Bash startup hooks.
    '-c',
    'allow_login_shell=false',
    '-c',
    'shell_environment_policy.exclude=["BASH_ENV"]',
    '-c',
    `developer_instructions=${JSON.stringify(git ? [OUTPUT_INSTRUCTIONS, git.note, GIT_ACCESS].join(' ') : OUTPUT_INSTRUCTIONS)}`,
    '-c',
    `tool_output_token_limit=${OUTPUT_TOKENS}`,
    ...(request.effort === undefined ? [] : ['-c', `model_reasoning_effort="${request.effort}"`]),
    '--',
    request.prompt,
  ]
}
