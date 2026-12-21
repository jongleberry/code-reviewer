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

const COMMAND_OUTPUT_TOKENS = 25_000
const TOOL_OUTPUT_TOKENS = 32_768
const OUTPUT_INSTRUCTIONS = [
  `For each command, set max_output_tokens to ${COMMAND_OUTPUT_TOKENS} on exec_command and write_stdin.`,
  `When using functions.exec, start each call with // @exec: {"max_output_tokens":${TOOL_OUTPUT_TOKENS}} on its own line.`,
  // functions.exec returns every command in one call as one result, cut at the call's token limit.
  // A batch of reads (Promise.all or a loop) is cut as a whole and the model sees a truncated read.
  'Make one functions.exec call per file or file-part you read: one command reads one file or one part of a file, and never read several files or parts in one call. Small commands that are not file reads, such as grep or git log, may share a call.',
].join(' ')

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
    `developer_instructions=${JSON.stringify(git ? OUTPUT_INSTRUCTIONS + ' ' + git.note : OUTPUT_INSTRUCTIONS)}`,
    '-c',
    `tool_output_token_limit=${TOOL_OUTPUT_TOKENS}`,
    ...(request.effort === undefined ? [] : ['-c', `model_reasoning_effort="${request.effort}"`]),
    '--',
    request.prompt,
  ]
}
